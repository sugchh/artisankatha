import { CASH_ON_DELIVERY } from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"
import {
  createOrUpdateOrderPaymentCollectionWorkflow,
  createPaymentSessionsWorkflow,
} from "@medusajs/medusa/core-flows"

import { underCaptureLock } from "../../../lib/cod-capture"
import {
  PAID_FOR_ORDER_FIELDS,
  payingPayments,
  type OrderOfPayment,
  type OrderPayment,
} from "../../../lib/order-view"
import type { ShipmentPlan } from "./read-shipment-plan"

// The payment that the courier's cash is recorded on, for a cash order that was edited in Admin
// before its parcel (ADR 0171). Medusa cancels the payment that the order was placed with, and asks for
// the whole of the new total in a payment collection with no payment in it. The delivery would then
// find a cancelled payment, which nothing can capture, and the cash would read unpaid until the operator
// marked it. So the parcel's own payment is opened here, at what the order has outstanding, and the
// rest of the order's life goes as that of an order nobody edited. It is opened under the lock that a
// capture is recorded under, and once: an order that has a cash payment that stands is left alone. A
// run that stopped halfway leaves a session with no payment, which the next one replaces.
export const openCashPaymentStep = createStep(
  "open-cash-payment",
  async ({ order_id, payment_method, shipped }: ShipmentPlan, { container }) => {
    if (shipped || payment_method !== "cod" || (await hasPayment(container, order_id))) {
      return new StepResponse(undefined)
    }
    await underCaptureLock(container, order_id, undefined, async () => {
      if (await hasPayment(container, order_id)) return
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

type PaymentRow = OrderPayment & Readonly<{ canceled_at?: Date | string | null }>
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
      "payment_collections.payments.canceled_at",
    ],
    filters: { id: orderId },
  })
  // Typed by hand, so the code reads the same with or without Medusa's generated types.
  return data[0] as unknown as OrderRow
}

/** Whether a payment of the order's own stands, for the courier's cash to be recorded on. */
const hasPayment = async (container: MedusaContainer, orderId: string) =>
  payingPayments(await readPayments(container, orderId)).some((payment) => !payment.canceled_at)
