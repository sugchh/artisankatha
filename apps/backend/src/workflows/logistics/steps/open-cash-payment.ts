import { CASH_ON_DELIVERY, type Paise } from "@artisankatha/shared"
import type { BigNumberInput, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"
import {
  createOrUpdateOrderPaymentCollectionWorkflow,
  createPaymentSessionsWorkflow,
} from "@medusajs/medusa/core-flows"

import { underCaptureLock } from "../../../lib/cod-capture"
import { paiseOf } from "../../../lib/money"
import {
  PAID_FOR_ORDER_FIELDS,
  payingPayments,
  type OrderOfPayment,
  type OrderPayment,
} from "../../../lib/order-view"
import { sameMoney } from "../../../lib/parcel-money"
import type { ShipmentPlan } from "./read-shipment-plan"

// The payment that the courier's cash is recorded on, for a cash order that was edited in Admin
// before its parcel (ADR 0171). Medusa cancels the payment that the order was placed with, and asks for
// the whole of the new total in a payment collection with no payment in it. The delivery would then
// find a cancelled payment, which nothing can capture, and the cash would read unpaid until the operator
// marked it. So the parcel's own payment is opened here, at what the order has outstanding, and the
// rest of the order's life goes as that of an order nobody edited. It is opened under the lock that a
// capture is recorded under, and once: an order whose cash payment is of what the courier collects is
// left alone.
//
// One of any other amount is cancelled here, with its collection. An edit whose Confirm was cut short
// after Medusa had changed the order, or that had one write fail, leaves the first payment standing, and
// says no more of it. The delivery then recorded the amount of before: ₹2,998 where the courier had
// collected ₹1,499, and Admin offered the shopper the rest. A run that stopped halfway leaves a session
// with no payment, or a cancelled collection whose payment stands, and the next one goes on from either.
export const openCashPaymentStep = createStep(
  "open-cash-payment",
  async ({ order_id, payment_method, shipped, total_paise }: ShipmentPlan, { container }) => {
    if (shipped || payment_method !== "cod") return new StepResponse(undefined)
    const isOpen = async () => {
      const { right, wrong } = await standingPayments(container, order_id, total_paise)
      return right.length === 1 && wrong.length === 0
    }
    if (await isOpen()) return new StepResponse(undefined)
    await underCaptureLock(container, order_id, undefined, async () => {
      const { right, wrong } = await standingPayments(container, order_id, total_paise)
      for (const { id, collection_id } of [...wrong, ...right.slice(1)]) {
        const payments = container.resolve(Modules.PAYMENT)
        await payments.updatePaymentCollections(collection_id, { status: "canceled" })
        await payments.cancelPayment(id)
      }
      if (right.length > 0) return
      await createOrUpdateOrderPaymentCollectionWorkflow(container).run({ input: { order_id } })
      const { payment_collections } = await readPayments(container, order_id)
      const asked = payment_collections?.find((collection) =>
        ["not_paid", "awaiting"].includes(collection?.status ?? "")
      )
      if (!asked) {
        throw new MedusaError(
          MedusaError.Types.UNEXPECTED_STATE,
          `Order ${order_id} has no payment for the courier's cash, and Medusa asks for none`
        )
      }
      const { result: session } = await createPaymentSessionsWorkflow(container).run({
        input: { payment_collection_id: asked.id, provider_id: CASH_ON_DELIVERY },
      })
      await container.resolve(Modules.PAYMENT).authorizePaymentSession(session.id, {})
    })
    return new StepResponse(undefined)
  }
)

type PaymentRow = OrderPayment &
  Readonly<{ id: string; amount: BigNumberInput; canceled_at?: Date | string | null }>
type CollectionRow = Readonly<{
  id: string
  status: string
  payments?: readonly (PaymentRow | null)[] | null
}>
type OrderRow = OrderOfPayment &
  Readonly<{ payment_collections?: readonly (CollectionRow | null)[] | null }>

async function readPayments(container: MedusaContainer, orderId: string): Promise<OrderRow> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "order",
    fields: [
      ...PAID_FOR_ORDER_FIELDS,
      "payment_collections.id",
      "payment_collections.status",
      "payment_collections.payments.id",
      "payment_collections.payments.amount",
      "payment_collections.payments.canceled_at",
    ],
    filters: { id: orderId },
  })
  // Typed by hand, so the code reads the same with or without Medusa's generated types.
  return data[0] as unknown as OrderRow
}

/**
 * The order's own payments that stand, for the courier's cash to be recorded on: those of what the
 * courier collects, and those of another amount.
 */
async function standingPayments(container: MedusaContainer, orderId: string, collects: Paise) {
  const order = await readPayments(container, orderId)
  const own = payingPayments(order)
  const standing = (order.payment_collections ?? []).flatMap((collection) =>
    (collection?.payments ?? []).flatMap((payment) =>
      collection && payment && !payment.canceled_at && own.includes(payment)
        ? [{ id: payment.id, amount: payment.amount, collection_id: collection.id }]
        : []
    )
  )
  const isRight = ({ amount }: Readonly<{ amount: BigNumberInput }>) =>
    sameMoney(paiseOf(amount), collects)
  return { right: standing.filter(isRight), wrong: standing.filter((one) => !isRight(one)) }
}
