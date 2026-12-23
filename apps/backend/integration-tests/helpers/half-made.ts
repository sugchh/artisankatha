import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"

// What a backend leaves that dies while it makes an order (ADRs 0164 and 0172). Medusa writes the
// order's link to its cart, its link to the payment, the cart's end and the reservation side by side,
// each in a table of its own, and only then the payment. So a whole order that a suite placed is put
// back to each of these by taking away what the backend hadn't written yet. The rows are those that a
// real backend left, killed at each place.

type Database = Readonly<{ raw: (sql: string, values: unknown[]) => Promise<{ rows: any[] }> }>

const PAYMENT_COLLECTION =
  "(select payment_collection_id from order_payment_collection where order_id = ?)"

export function halfMade(container: MedusaContainer, db: Database) {
  const run = async (sql: string, id: string) => void (await db.raw(sql, [id]))

  return {
    /** The attempt hasn't heard of its order: the job finds it as it finds any that is unfinished. */
    unsettled: (orderId: string) =>
      run(
        `update payment_attempt set status = 'settling', order_id = null, settled_at = null,
            last_reconciled_at = null
          where id = (select metadata->>'attempt_id' from "order" where id = ?)`,
        orderId
      ),

    /** No piece was reserved: there is no row of it at all, and the stock counts none. */
    unreserved: (orderId: string) =>
      run(
        `with never as (
            delete from reservation_item where line_item_id in
              (select item_id from order_item where order_id = ?)
            returning inventory_item_id, quantity),
          units as (select inventory_item_id, sum(quantity) as reserved from never group by 1)
          update inventory_level level
            set reserved_quantity = level.reserved_quantity - units.reserved,
              raw_reserved_quantity = jsonb_build_object(
                'value', (level.reserved_quantity - units.reserved)::text, 'precision', 20)
            from units where level.inventory_item_id = units.inventory_item_id`,
        orderId
      ),

    /** The cart wasn't ended, so its shopper still finds the bag as it was. */
    withCartOpen: (orderId: string) =>
      run(
        `update cart set completed_at = null
          where id = (select cart_id from order_cart where order_id = ?)`,
        orderId
      ),

    /** The order isn't linked to its cart. */
    withoutCart: (orderId: string) => run("delete from order_cart where order_id = ?", orderId),

    /** The order isn't linked to its cart's payment. */
    withoutPaymentLink: (orderId: string) =>
      run("delete from order_payment_collection where order_id = ?", orderId),

    /** No payment was recorded, though Razorpay may hold one. */
    async unpaid(orderId: string): Promise<void> {
      // An order paid online has its capture too, and its transaction, which its sums follow.
      const orders = container.resolve(Modules.ORDER)
      const recorded = await orders.listOrderTransactions({ order_id: orderId })
      if (recorded.length > 0) await orders.deleteOrderTransactions(recorded.map(({ id }) => id))
      await run(
        `delete from capture where payment_id in
          (select id from payment where payment_collection_id in ${PAYMENT_COLLECTION})`,
        orderId
      )
      await run(`delete from payment where payment_collection_id in ${PAYMENT_COLLECTION}`, orderId)
      await run(
        `update payment_session set status = 'pending', authorized_at = null
          where payment_collection_id in ${PAYMENT_COLLECTION}`,
        orderId
      )
      await run(
        `update payment_collection set status = 'not_paid', authorized_amount = null,
            captured_amount = null, completed_at = null
          where id in ${PAYMENT_COLLECTION}`,
        orderId
      )
    },
  }
}
