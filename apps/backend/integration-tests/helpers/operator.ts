import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import type { CreatedPiece } from "./catalog"
import { eventsHaveRun } from "./events"

// What the operator does to an order's money in Admin, each as the dashboard's own button sends it: the
// order edited, its payment captured, what is left marked as paid, a refund, and a return received.
// Each waits until what it announced has run. And the order's money as its rows then hold it.

/** The booted backend's HTTP client, as the test runner hands it to a suite. */
type Api = Readonly<{
  get: (path: string, config?: object) => Promise<{ status: number; data: any }>
  post: (path: string, body?: unknown, config?: object) => Promise<{ status: number; data: any }>
}>

type Answer = Readonly<{ status: number; data: any }>

/** A payment as Admin's order page holds it. */
type AdminPayment = Readonly<{
  id: string
  provider_id: string
  amount: number
  captured_at: string | null
  canceled_at: string | null
}>

/** The order's money as its rows hold it, in rupees. */
export type OrderMoney = Readonly<{
  total: number
  outstanding: number
  /** Its transactions, the oldest first: `capture 1598`, `refund -200`. */
  recorded: readonly string[]
  /** Its payments, each by its provider, with whether it was captured or cancelled. */
  payments: readonly string[]
}>

export type OperatorDeps = Readonly<{
  api: Api
  container: MedusaContainer
  /** The headers of the signed-in operator. */
  admin: Record<string, string>
}>

export function operatorOf({ api, container, admin }: OperatorDeps) {
  /** An Admin request as the dashboard sends it, whatever it answers. */
  const press = async (path: string, body: unknown = {}): Promise<Answer> => {
    const answer = await api.post(path, body, { headers: admin, validateStatus: () => true })
    await eventsHaveRun()
    return answer
  }
  /** An Admin request that must succeed. */
  const pressed = async (path: string, body: unknown = {}) => {
    const { status, data } = await press(path, body)
    if (status !== 200) throw new Error(`${path} answered ${status}: ${data?.message}`)
    return data
  }
  const orderOf = async (orderId: string) => {
    const fields = "*items,*payment_collections,*payment_collections.payments"
    const { data } = await api.get(`/admin/orders/${orderId}?fields=${fields}`, { headers: admin })
    return data.order as {
      items: { id: string; quantity: number }[]
      payment_collections: { id: string; status: string; payments?: AdminPayment[] }[]
    }
  }
  const paymentsOf = async (orderId: string) =>
    (await orderOf(orderId)).payment_collections.flatMap(({ payments }) => payments ?? [])
  const firstRefundReason = async () => {
    const { data } = await api.get("/admin/refund-reasons", { headers: admin })
    return String(data.refund_reasons[0].id)
  }

  return {
    press,
    pressed,

    /** Edit order: the first line's quantity changed, or one more piece added; then confirmed. */
    async edited(
      orderId: string,
      change: Readonly<{ quantity: number }> | Readonly<{ add: CreatedPiece }>
    ): Promise<void> {
      const { items } = await orderOf(orderId)
      const edit = `/admin/order-edits/${orderId}`
      await pressed("/admin/order-edits", { order_id: orderId })
      if ("add" in change) {
        const added = [{ variant_id: change.add.variant_id, quantity: 1 }]
        await pressed(`${edit}/items`, { items: added })
      } else {
        await pressed(`${edit}/items/item/${items[0]!.id}`, { quantity: change.quantity })
      }
      await pressed(`${edit}/request`)
      await pressed(`${edit}/confirm`)
    },

    /** Capture payment, on the order's payment that nobody captured yet: the press, to make. */
    async capturePayment(orderId: string): Promise<() => Promise<Answer>> {
      const open = (await paymentsOf(orderId)).find((one) => !one.captured_at && !one.canceled_at)
      if (!open) throw new Error(`order ${orderId} has no payment to capture`)
      return () => press(`/admin/payments/${open.id}/capture`)
    },

    /** Mark as paid, on what the order has outstanding: the press, to make. */
    async markAsPaid(orderId: string): Promise<() => Promise<Answer>> {
      const { payment_collections } = await orderOf(orderId)
      const left = payment_collections.find(({ status }) => status === "not_paid")
      if (!left) throw new Error(`order ${orderId} has nothing to mark as paid`)
      const path = `/admin/payment-collections/${left.id}/mark-as-paid`
      return () => press(path, { order_id: orderId })
    },

    /**
     * Refund on the order's first captured payment, or on the one of the provider named, with a refund
     * reason chosen in Admin's form when `reason` says so.
     */
    async refund(
      orderId: string,
      amount: number,
      {
        note,
        provider,
        reason = false,
      }: Readonly<{ note?: string; provider?: string; reason?: boolean }> = {}
    ): Promise<Answer> {
      const paid = (await paymentsOf(orderId)).find(
        (one) => one.captured_at && (!provider || one.provider_id === provider)
      )
      if (!paid) throw new Error(`order ${orderId} has no captured payment to refund`)
      const chosen = reason ? { refund_reason_id: await firstRefundReason() } : {}
      const body = { amount, ...(note ? { note } : {}), ...chosen }
      return press(`/admin/payments/${paid.id}/refund`, body)
    },

    /**
     * Pieces of the order's first line asked back, for the reason a `value` names, and received in
     * as many goes as `goes` lists.
     */
    async returned(
      orderId: string,
      {
        goes,
        locationId,
        reason,
      }: Readonly<{
        goes: readonly number[]
        locationId: string
        reason?: string
      }>
    ): Promise<void> {
      const { items } = await orderOf(orderId)
      const { data } = await api.get("/admin/return-reasons", { headers: admin })
      const reasonId = (data.return_reasons as { id: string; value: string }[]).find(
        ({ value }) => value === reason
      )?.id
      const pieces = (quantity: number) => ({ id: items[0]!.id, quantity })
      const asked = goes.reduce((sum, go) => sum + go, 0)
      const made = await pressed("/admin/returns", { order_id: orderId, location_id: locationId })
      const path = `/admin/returns/${made.return.id}`
      const line = { ...pieces(asked), ...(reasonId ? { reason_id: reasonId } : {}) }
      await pressed(`${path}/request-items`, { items: [line] })
      await pressed(`${path}/request`)
      for (const go of goes) {
        await pressed(`${path}/receive`)
        await pressed(`${path}/receive-items`, { items: [pieces(go)] })
        await pressed(`${path}/receive/confirm`)
      }
    },

    /** The order's money as its rows hold it. */
    async moneyOf(orderId: string): Promise<OrderMoney> {
      const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
        entity: "order",
        fields: [
          "total",
          "summary.*",
          "transactions.reference",
          "transactions.amount",
          "transactions.created_at",
          "payment_collections.payments.provider_id",
          "payment_collections.payments.amount",
          "payment_collections.payments.captured_at",
          "payment_collections.payments.canceled_at",
          "payment_collections.payments.created_at",
        ],
        filters: { id: orderId },
      })
      // Typed by hand: the check runs without Medusa's generated types too.
      const order = data[0] as unknown as {
        total: unknown
        summary: { pending_difference: unknown }
        transactions?: { reference: string; amount: unknown; created_at: string }[]
        payment_collections?: { payments?: (AdminPayment & { created_at: string })[] }[]
      }
      const byAge = (a: { created_at: string }, b: { created_at: string }) =>
        new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
      return {
        total: Number(order.total),
        outstanding: Number(order.summary.pending_difference),
        recorded: [...(order.transactions ?? [])]
          .sort(byAge)
          .map(({ reference, amount }) => `${reference} ${Number(amount)}`),
        payments: (order.payment_collections ?? [])
          .flatMap(({ payments }) => payments ?? [])
          .sort(byAge)
          .map(({ provider_id, amount, captured_at, canceled_at }) =>
            [
              provider_id.replace(/^pp_/, ""),
              Number(amount),
              ...(captured_at ? ["captured"] : []),
              ...(canceled_at ? ["cancelled"] : []),
            ].join(" ")
          ),
      }
    },
  }
}
