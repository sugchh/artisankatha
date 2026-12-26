import {
  CASH_ON_DELIVERY,
  PAYMENT_PROVIDERS,
  PAYMENT_PROVIDER_IDS,
  OrderViewResponse,
  RAZORPAY,
  WhatsIncludedV1,
  includedSentences,
  istDate,
  optionLine,
  orderAmounts,
  paise,
  readOrderMeta,
  toPaise,
  wontArrive,
  type AddressLike,
  type OrderStage,
  type OrderViewDTO,
  type OrderViewItemDTO,
  type OrderViewStepDTO,
  type Paise,
  type PaymentProvider,
  type UnreadOrderDTO,
} from "@artisankatha/shared"
import type { BigNumberInput, MedusaContainer } from "@medusajs/framework/types"
import {
  ContainerRegistrationKeys,
  MathBN,
  MedusaError,
  RefundStatus,
} from "@medusajs/framework/utils"

import { UTR } from "../modules/cod/service"
import { INVOICING_MODULE } from "../modules/invoicing"
import { readOrderInvoices, type OrderInvoice } from "../modules/invoicing/document"
import type InvoicingModuleService from "../modules/invoicing/service"
import {
  PARCEL_FULFILMENT_FIELDS,
  PARCEL_SHIPMENT_FIELDS,
  awbOf,
  shipmentOf,
  type FulfilmentRow,
  type ParcelShipmentRow,
} from "../modules/logistics/shipping"
import { lastStatusOf, wayBackOf, type WayBack } from "../modules/logistics/tracking"
import { withClosedAccounts } from "./closed-accounts"
import { iso, isoOrNull } from "./dates"
import { givenOf, leftOf, leftToRefund, type PaymentMoney } from "./refunds-owed"
import { reportFailure } from "./report"

// The order view (ADR 0101): one read of the order through Query, shaped into the shared view that
// the order's page renders. It belongs to no module: it reads the order, its lines and address, its
// payments with their refunds, and its fulfilments, which Medusa's own Store API routes don't
// answer in one call, and then its invoice from the invoicing module (ADR 0140) and its shipments,
// the logistics module's rows, through Query (ADR 0141). A page of the account's orders is one read
// too, and one more each for their invoices and their shipments, each order shaped the same way, so
// its card and its page say the same about it (ADR 0136). Each line follows its piece and its
// variant through Medusa's links in the same read, as the invoice does, for what the order's pages
// and emails say beside its title (ADR 0145): the option the bag named it by, what is included, made
// to order, and whether it may come back, from the piece's facts as they stand now. A piece whose
// facts are gone says none of them, and may come back. The phone confirmation is the instant
// Create shipment's "Confirmed by phone" wrote on the order. The parcel is the one that says where
// the order stands (`parcelOf`), read from its fulfilment: the AWB and the courier's tracking page
// from the moment it is booked until it comes back, and the packed, shipped and delivered days; and
// from the shipment row, the courier's last scan (ADR 0143) and its way back (ADR 0206). The delivery
// promise is the one the payment attempt froze on the cart, which Medusa copied onto the order
// with the attempt's id (ADR 0137). The backend's own work, such as the order's emails, reads an
// order by its id alone, with the account that placed it (ADR 0139).

/** What orderAddress reads of one of an order's addresses, for Query. */
export function addressFields<Prefix extends string>(prefix: Prefix) {
  return [
    `${prefix}.first_name`,
    `${prefix}.last_name`,
    `${prefix}.address_1`,
    `${prefix}.address_2`,
    `${prefix}.city`,
    `${prefix}.province`,
    `${prefix}.postal_code`,
    `${prefix}.phone`,
    `${prefix}.metadata`,
  ] as const
}

/**
 * What paidForOrder reads of an order, for Query. Every read of an order's payments spreads these:
 * with one of them missing, a payment that never paid for the order reads as if it had.
 */
export const PAID_FOR_ORDER_FIELDS = [
  "created_at",
  "metadata",
  "payment_collections.payments.data",
  "payment_collections.payments.refunds.status",
  "payment_collections.payments.refunds.created_at",
] as const

/** What paymentMethodOf reads of an order, for Query. */
export const PAYMENT_METHOD_FIELDS = [
  ...PAID_FOR_ORDER_FIELDS,
  "payment_collections.payments.provider_id",
] as const

const ORDER_FIELDS = [
  "id",
  "display_id",
  "email",
  "status",
  "shipping_total",
  "total",
  "items.title",
  "items.product_title",
  "items.product_handle",
  "items.quantity",
  "items.unit_price",
  "items.adjustments.amount",
  "items.thumbnail",
  "items.product.variants.id",
  "items.product.product_details.whats_included",
  "items.product.product_details.is_assorted",
  "items.product.product_details.assorted_note",
  "items.product.product_details.stock_nature",
  "items.product.product_details.returnable",
  "items.variant.options.value",
  "items.variant.options.option.title",
  ...addressFields("shipping_address"),
  ...PAYMENT_METHOD_FIELDS,
  "payment_collections.payments.amount",
  "payment_collections.payments.captured_at",
  "payment_collections.payments.canceled_at",
  "payment_collections.payments.captures.amount",
  "payment_collections.payments.refunds.amount",
  "payment_collections.payments.refunds.note",
  ...PARCEL_FULFILMENT_FIELDS,
] as const

/** Which orders a read takes: the customer's own, or the one of theirs that the id names. */
type OrderViewFilters = Readonly<{ customer_id: string; id?: string }>

/** A page of a read: how many orders to pass by, and how many to take after them. */
type OrderViewPage = Readonly<{ skip: number; take: number }>

/** An order as a read answers it: its id, and its view. */
type OrderViewRow = Readonly<{ id: string; order: OrderViewDTO }>

/** The orders a read found, each to be shaped into its view, and how many its filters name. */
type FoundOrders = Readonly<{
  rows: readonly OrderRow[]
  count: number
  viewed: (order: OrderRow) => OrderViewDTO
}>

/**
 * The orders these filters name, newest first, each as its view, and how many they name in all.
 * With a page, the read takes that page alone. Medusa's own order routes leave out a draft the
 * operator makes in Admin, and so does the view.
 *
 * An order that can't be shown is named in `unread`, and shuts none of the others (ADR 0194): one
 * without an address, as a draft leaves it, or one that its page wouldn't take, such as one edited to
 * no pieces. The operator is told of it.
 */
export async function readOrderViews(
  scope: MedusaContainer,
  filters: OrderViewFilters,
  page?: OrderViewPage
): Promise<Readonly<{ orders: OrderViewRow[]; unread: UnreadOrderDTO[]; count: number }>> {
  const { rows, count, viewed } = await findOrders(scope, filters, page)
  const orders: OrderViewRow[] = []
  const unread: UnreadOrderDTO[] = []
  for (const row of rows) {
    try {
      const order = viewed(row)
      const { error } = OrderViewResponse.safeParse(order)
      if (error) throw error
      orders.push({ id: row.id, order })
    } catch (error) {
      unread.push({ id: row.id, display_id: Number(row.display_id) })
      const logger = scope.resolve(ContainerRegistrationKeys.LOGGER)
      reportFailure(logger, "order_unreadable", { order_id: row.id }, error)
    }
  }
  return { orders, unread, count }
}

/**
 * The order an order link's token names, as its view, or null when there is none (ADR 0145). The
 * token alone opens the order, so this is the one read of an order by its id without its customer.
 */
export async function readLinkedOrderView(
  scope: MedusaContainer,
  orderId: string
): Promise<OrderViewDTO | null> {
  return readOne(scope, { id: orderId })
}

/** The one order that an id names, as its view, or null when there is none. */
async function readOne(
  scope: MedusaContainer,
  filters: Readonly<{ customer_id?: string; id: string }>
): Promise<OrderViewDTO | null> {
  const { rows, viewed } = await findOrders(scope, filters)
  return rows[0] ? viewed(rows[0]) : null
}

/** The orders these filters name, newest first, a customer named or not. */
async function findOrders(
  scope: MedusaContainer,
  filters: Readonly<{ customer_id?: string; id?: string }>,
  page?: OrderViewPage
): Promise<FoundOrders> {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data, metadata } = await query.graph({
    entity: "order",
    fields: [...ORDER_FIELDS],
    filters: { ...filters, is_draft_order: false },
    // The id after the instant, so two orders of one millisecond keep one order between pages.
    pagination: { ...page, order: { created_at: "DESC", id: "DESC" } },
  })
  const rows = data as OrderRow[]
  const ids = rows.map((order) => order.id)
  const [invoices, shipments] = await Promise.all([
    readOrderInvoices(scope.resolve<InvoicingModuleService>(INVOICING_MODULE), ids),
    readOrderShipments(scope, ids),
  ])
  return {
    rows,
    count: metadata?.count ?? rows.length,
    viewed: (order) =>
      viewOf(
        order,
        invoices.find((invoice) => invoice.order_id === order.id),
        shipments.filter((shipment) => shipment.order_id === order.id)
      ),
  }
}

/** Every shipment of these orders, in one read. */
export async function readOrderShipments(
  scope: MedusaContainer,
  orderIds: readonly string[]
): Promise<ParcelShipmentRow[]> {
  if (orderIds.length === 0) return []
  const { data } = await scope.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "shipment",
    fields: [...PARCEL_SHIPMENT_FIELDS],
    filters: { order_id: [...orderIds] },
  })
  return data as ParcelShipmentRow[]
}

/**
 * The order these filters name, as its view, or null when there is none. The account's route
 * names the order and its customer together, so another customer's order reads as none.
 */
export async function readOrderView(
  scope: MedusaContainer,
  filters: OrderViewFilters & Readonly<{ id: string }>
): Promise<OrderViewDTO | null> {
  return readOne(scope, filters)
}

/** An order as the backend's own work reads it. */
export type OrderRecord = Readonly<{
  id: string
  view: OrderViewDTO
  /** What the view's refunds come to, but for those that went by UPI of an order paid online. */
  refund_paise: Paise
  /** Medusa's switch for an order that gets no email. */
  no_notification: boolean
  /** The account that placed the order, or what stands for a closed one (ADR 0215), or null for none. */
  account: Readonly<{ email: string; first_name: string }> | null
}>

/** The order with Medusa's switch for its emails, and its customer. */
type RecordRow = OrderRow &
  Readonly<{
    customer_id?: string | null
    no_notification?: boolean | null
    customer?: Readonly<{
      email?: string | null
      first_name?: string | null
      has_account?: boolean | null
    }> | null
  }>

/**
 * The order an id names, for the backend's own work alone: its view, its switch for emails, and the
 * account that placed it, a customer with an account, never a guest's record. Null when there is no
 * such order. A route reads an order with readOrderView, or with readLinkedOrderView behind an order
 * link's token.
 */
export async function readOrderRecord(
  scope: MedusaContainer,
  orderId: string
): Promise<OrderRecord | null> {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "order",
    fields: [
      ...ORDER_FIELDS,
      "no_notification",
      "customer_id",
      "customer.email",
      "customer.first_name",
      "customer.has_account",
    ],
    filters: { id: orderId, is_draft_order: false },
  })
  const [order] = await withClosedAccounts(scope, data as RecordRow[])
  if (!order) return null
  const { customer } = order
  const [[invoice], shipments] = await Promise.all([
    readOrderInvoices(scope.resolve<InvoicingModuleService>(INVOICING_MODULE), [order.id]),
    readOrderShipments(scope, [order.id]),
  ])
  const view = viewOf(order, invoice, shipments)
  return {
    id: order.id,
    view,
    refund_paise: paise(
      view.refunds.reduce((sum, { amount_paise, by_upi }) => sum + (by_upi ? 0 : amount_paise), 0)
    ),
    no_notification: order.no_notification === true,
    account: hasAccount(customer)
      ? { email: customer.email, first_name: customer.first_name ?? "" }
      : null,
  }
}

/** Whether an email can go to a customer: an account's, never a guest's record. */
export function hasAccount<
  Customer extends Readonly<{ email?: string | null; has_account?: boolean | null }>,
>(customer: Customer | null | undefined): customer is Customer & { email: string } {
  return Boolean(customer?.has_account && customer.email)
}

/**
 * An order as ORDER_FIELDS reads it, with its invoice if it has one and its shipments, shaped into
 * its view.
 */
function viewOf(
  order: OrderRow,
  invoice: OrderInvoice | undefined,
  shipments: readonly ParcelShipmentRow[]
): OrderViewDTO {
  const { email, shipping_address: address } = order
  // The store's checkout gives every order both, so an order without one is a fault to see.
  if (!email || !address) {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      `Order ${order.id} has no email or no delivery address`
    )
  }
  const { charged, refunds, by_upi } = paymentsOf(order)
  const lines = (order.items ?? []).flatMap((item) => (item ? [item] : []))
  const amounts = orderAmounts({
    lines: lines.map(linePrice),
    delivery: Number(order.shipping_total),
    charged,
  })
  const payment_method = paymentMethodOf(order)
  const meta = readOrderMeta(order.metadata)
  const { shipment, fulfilment, way_back } = parcelOf(shipments, order.fulfillments ?? [])
  // All of it goes back once the operator cancels the order, or once the courier brings back what was
  // paid for online (ADR 0206). Nobody has paid for a cash order's parcel that comes back.
  const goesBack = order.status === "canceled" || (isPaidOnline(order) && way_back !== null)
  const owed = goesBack ? leftToGiveBack(order) : paise(0)
  const earlier = order.status === "canceled" ? meta?.refund_earlier_paise : undefined
  const awb = fulfilment ? awbOf(fulfilment) : null
  const trackingUrl = fulfilment?.labels?.[0]?.tracking_url ?? null
  const facts: StepFacts = {
    placed_at: iso(order.created_at),
    stage: orderStage(order, fulfilment, way_back),
    payment_method,
    cod_confirmed_at: payment_method === "cod" ? (meta?.cod_confirmed_at ?? null) : null,
    promise: meta?.promise ?? null,
  }
  return {
    display_id: Number(order.display_id),
    email,
    ...facts,
    items: lines.map((item, index) => {
      const title = item.product_title ?? item.title
      const facts = lineFacts(item)
      return {
        title,
        option: facts.option,
        handle: item.product_handle ?? null,
        // Query hands an order line's quantity and amounts as Medusa's BigNumber.
        quantity: Number(item.quantity),
        unit_paise: toPaise(Number(item.unit_price)),
        total_paise: amounts.lines[index]!,
        // The title beside the photograph names the piece, so a screen reader passes it by.
        image: item.thumbnail ? { url: item.thumbnail, alt: "" } : null,
        included: facts.included,
        made_to_order: facts.made_to_order,
        returnable: facts.returnable,
      }
    }),
    address: orderAddress(address),
    totals: amounts.totals,
    steps: orderSteps(facts, {
      packed_at: isoOrNull(fulfilment?.created_at),
      shipped_at: isoOrNull(fulfilment?.shipped_at),
      delivered_at: isoOrNull(fulfilment?.delivered_at),
    }),
    // The courier's page and its last word are about the way to the buyer, which is over (ADR 0206).
    parcel:
      awb && trackingUrl && !way_back
        ? {
            awb,
            tracking_url: trackingUrl,
            last_status: shipment ? lastStatusOf(shipment) : null,
          }
        : null,
    invoice: invoice
      ? { number: invoice.number, issued_at: iso(invoice.issued_at), status: invoice.status }
      : null,
    refunds,
    ...(earlier !== undefined && { refund_earlier_paise: paise(earlier) }),
    ...(owed > 0 && { refund_owed_paise: owed }),
    ...(by_upi !== undefined && { refund_by_upi_paise: by_upi }),
  }
}

/**
 * What all the pieces of a line cost, and what a promotion takes off them, in rupees (ADR 0194).
 * Medusa's own total of a line leaves out the pieces that came back, so that a line whose pieces all
 * did would read ₹0 over a total that was paid. The store's discounts include GST as its prices do
 * (ADR 0117), so one comes straight off the other.
 */
function linePrice({ unit_price, quantity, adjustments }: LineRow) {
  const amounts = (adjustments ?? []).map((one) => (one?.amount ?? 0) as BigNumberInput)
  return {
    price: MathBN.mult(unit_price as BigNumberInput, quantity as BigNumberInput).toNumber(),
    discount: MathBN.sum(...amounts).toNumber(),
  }
}

/** An order line as ORDER_FIELDS reads it, with its piece and its variant through their links. */
type LineRow = Readonly<{
  title: string
  product_title?: string | null
  product_handle?: string | null
  quantity: unknown
  unit_price: unknown
  /** What promotions take off the whole line, an amount each. */
  adjustments?: readonly (Readonly<{ amount: unknown }> | null)[] | null
  thumbnail?: string | null
  product?: Readonly<{
    variants?: readonly unknown[] | null
    product_details?: DetailsRow | null
  }> | null
  variant?: Readonly<{
    options?:
      | readonly (Readonly<{
          value: string
          option?: Readonly<{ title: string }> | null
        }> | null)[]
      | null
  }> | null
}>

/** The facts of a piece that its order lines say, as ORDER_FIELDS reads them. */
type DetailsRow = Readonly<{
  whats_included?: unknown
  is_assorted?: boolean | null
  assorted_note?: string | null
  stock_nature?: string | null
  returnable?: boolean | null
}>

/**
 * What a line says beside its title, from its piece's facts and its variant as they stand: the
 * option, as the bag names a line ("Blouse piece: Included", none for a piece of one variant), what
 * is included, a sentence each, whether it is made to order, and whether it may come back, which a
 * made-to-order piece never may. A piece without facts says none of them, and may come back.
 */
export function lineFacts(
  item: Pick<LineRow, "product" | "variant">
): Pick<OrderViewItemDTO, "option" | "included" | "made_to_order" | "returnable"> {
  const details = item.product?.product_details ?? null
  const whatsIncluded = WhatsIncludedV1.safeParse(details?.whats_included)
  const madeToOrder = details?.stock_nature === "made_to_order"
  return {
    option: optionLine(
      { variants: item.product?.variants ?? [] },
      {
        options: (item.variant?.options ?? []).flatMap((value) =>
          value?.option ? [{ title: value.option.title, value: value.value }] : []
        ),
      }
    ),
    included:
      details && whatsIncluded.success
        ? includedSentences({
            whats_included: whatsIncluded.data,
            is_assorted: details.is_assorted === true,
            assorted_note: details.assorted_note ?? null,
          })
        : [],
    made_to_order: madeToOrder,
    returnable: !madeToOrder && details?.returnable !== false,
  }
}

/** The order as ORDER_FIELDS reads it: Query answers it untyped, so the view names what it reads. */
type OrderRow = PaidOrder<PaymentRow & MethodPayment> &
  Readonly<{
    display_id: unknown
    email?: string | null
    status: string
    metadata?: Record<string, unknown> | null
    total: unknown
    shipping_total: unknown
    items?: readonly (LineRow | null)[] | null
    shipping_address?: AddressRow | null
    fulfillments?: readonly (FulfilmentRow | null)[] | null
  }>

/**
 * A payment as ORDER_FIELDS reads it: its provider, its data, what it is for, when it was captured
 * and cancelled, and each refund of it.
 */
type PaymentRow = Readonly<{
  provider_id?: string | null
  data?: unknown
  amount: unknown
  captured_at?: Date | string | null
  canceled_at?: Date | string | null
  captures?: readonly ({ amount: unknown } | null)[] | null
  refunds?:
    | readonly ({
        amount: unknown
        created_at: string | Date
        status?: string | null
        note?: string | null
      } | null)[]
    | null
}>

/** An order's payments as Query reads them, whatever fields of each it asked for. */
export type PaymentCollections<Payment> = Readonly<{
  payment_collections?: readonly ({ payments?: readonly (Payment | null)[] | null } | null)[] | null
}>

type PaymentRows = PaymentCollections<PaymentRow> &
  OrderOfPayment &
  Readonly<{
    status?: string
    /** Medusa's order total, which a refund lowers: read only for an order that no payment paid for. */
    total: unknown
    fulfillments?: readonly (Pick<FulfilmentRow, "created_at" | "canceled_at"> | null)[] | null
  }>

/** The order's payments, from every collection, the gaps Query leaves dropped. */
function paymentRows<Payment>(order: PaymentCollections<Payment>): Payment[] {
  return (order.payment_collections ?? []).flatMap((collection) =>
    (collection?.payments ?? []).flatMap((payment) => (payment ? [payment] : []))
  )
}

/**
 * Whether a payment paid for its order (ADR 0168). An order takes over the payment collection of its
 * bag, and with it each payment of a making that failed just after the capture. Medusa cancels such a
 * payment and asks Razorpay to refund it. When Razorpay refuses, the reconciler gives it back later,
 * and nothing on the order says so.
 *
 * So what became of the money doesn't tell whose payment it is: the payment attempt does. The order
 * names the attempt that made it, and each payment the one that took it, and no order is made with
 * the payment of another (before-an-order.ts). `canceled_at` wouldn't do. Medusa also cancels the
 * payment of an order that stands, and it can cancel one just before the next try makes the order
 * with it. A payment or an order that names no attempt, such as one that Admin marked as paid, says
 * nothing here, and the payment is the order's.
 *
 * An attempt can also make its order with a payment that is refunded already, when the backend died
 * between the refund and the attempt's end. That payment never paid for the order either. The two
 * times can be compared: the backend writes both, by one clock. Only a refund that succeeded counts.
 * One that a crash left `pending` may never have reached Razorpay. With a date missing, the payment is
 * the order's.
 */
export function paidForOrder({ data, refunds }: OrderPayment, order: OrderOfPayment): boolean {
  const [own, took] = [readOrderMeta(order.metadata)?.attempt_id, attemptOf(data)]
  if (own && took && took !== own) return false
  const madeAt = order.created_at
  if (!madeAt) return true
  return !(refunds ?? []).some(
    (refund) =>
      refund?.status === RefundStatus.SUCCEEDED &&
      refund.created_at &&
      new Date(refund.created_at) < new Date(madeAt)
  )
}

/** The attempt that took a payment, from its data: the start wrote it, and the provider keeps it. */
function attemptOf(data: unknown): string | null {
  const { attempt_id } = (data ?? {}) as Readonly<{ attempt_id?: unknown }>
  return typeof attempt_id === "string" ? attempt_id : null
}

/** A payment, as `paidForOrder` reads it. */
export type OrderPayment = Readonly<{
  /** What its provider keeps of it, with the attempt that took it. */
  data?: unknown
  refunds?:
    | readonly (Readonly<{ status?: string | null; created_at?: Date | string | null }> | null)[]
    | null
}>

/** An order, as `paidForOrder` reads it. */
export type OrderOfPayment = Readonly<{
  created_at?: Date | string | null
  /** The attempt that made it, as the bag's metadata named it. */
  metadata?: unknown
}>

/** The payments of an order that paid for it, as `paidForOrder` tells them. */
export function payingPayments<Payment extends OrderPayment>(
  order: PaymentCollections<Payment> & OrderOfPayment
): Payment[] {
  return paymentRows(order).filter((payment) => paidForOrder(payment, order))
}

/** Whether a payment by Razorpay paid for an order, whatever else did. */
export function isPaidOnline(
  order: PaymentCollections<OrderPayment & Readonly<{ provider_id: string }>> & OrderOfPayment
): boolean {
  return payingPayments(order).some(({ provider_id }) => provider_id === RAZORPAY)
}

/** An order's payments with what each took and gave back, as the two rules below read them. */
type OrderMoney = PaymentCollections<
  OrderPayment & PaymentMoney & Readonly<{ provider_id: string }>
> &
  OrderOfPayment

/**
 * The payments whose money goes back the way it came. What was marked as paid of an order paid online
 * isn't one: the operator sends that by UPI (ADR 0191).
 */
function givingBack(order: OrderMoney) {
  const online = isPaidOnline(order)
  return payingPayments(order).filter((payment) => !online || !isMarkedAsPaid(payment))
}

/** What an order's payments have still to give back once all of it goes back, the delivery included. */
export function leftToGiveBack(order: OrderMoney): Paise {
  return leftToRefund(givingBack(order))
}

/** What the same payments have given back by their rows, with one that the bank then failed (`wentBack`). */
export function givenBack(order: OrderMoney): Paise {
  return paise(givingBack(order).reduce((sum, payment) => sum + givenOf(payment), 0))
}

/**
 * What the buyer was charged, and each refund since, of the payments that paid for the order alone
 * (paidForOrder): the money of another goes back to the shopper. The charge is the payments' own
 * amount (chargedBy), never Medusa's order total, which every refund lowers. A refund is what Medusa
 * recorded on a payment, through Razorpay or the operator's UPI transfer, with the IST day it was
 * started, the oldest first. An order that no payment paid for has no refund either, so its own total
 * is what it charged.
 *
 * What was marked as paid goes back by the operator's UPI transfer alone (ADR 0191). A refund of it
 * that names a UTR went that way. Cancel order has Medusa write one that names none, which sent nobody
 * anything: it is no refund yet, and `by_upi` has what is still to send.
 */
export function paymentsOf(
  order: PaymentRows
): Pick<OrderViewDTO, "refunds"> & Readonly<{ charged: Paise; by_upi?: Paise }> {
  const payments = payingPayments(order)
  const online = payments.some(({ provider_id }) => provider_id === RAZORPAY)
  const cancelled = order.status === "canceled"
  const written = payments.flatMap((payment) => {
    const marked = isMarkedAsPaid(payment)
    // One that Razorpay never answered for waits as `pending`: nobody knows that it went (ADR 0191).
    return (payment.refunds ?? []).flatMap((refund) => {
      if (!refund || refund.status === "pending") return []
      const sent = !marked || !cancelled || UTR.test(refund.note?.trim() ?? "")
      const amount = toPaise(Number(refund.amount))
      return [{ amount, at: new Date(refund.created_at), by_upi: online && marked, sent }]
    })
  })
  const unsent = written.reduce((sum, { amount, sent }) => sum + (sent ? 0 : amount), 0)
  // Of an order paid online, `refund_owed_paise` is Razorpay's alone.
  const parts = online ? payments.filter(isMarkedAsPaid) : []
  const left = parts.reduce((sum, payment) => sum + leftOf(payment), 0)
  const total = toPaise(Number(order.total))
  return {
    charged: payments.length === 0 ? total : chargedBy(payments, order.fulfillments ?? [], total),
    refunds: written
      .filter(({ sent }) => sent)
      .sort((a, b) => a.at.getTime() - b.at.getTime())
      .map(({ amount, at, by_upi }) => ({
        amount_paise: amount,
        started_on: istDate(at),
        ...(by_upi && { by_upi }),
      })),
    ...(cancelled && (parts.length > 0 || unsent > 0) && { by_upi: paise(unsent + left) }),
  }
}

/** Whether the operator marked a payment as paid, which Medusa's own provider keeps (ADR 0192). */
const isMarkedAsPaid = ({ provider_id }: Readonly<{ provider_id?: string | null }>) =>
  provider_id === SYSTEM_PROVIDER

/**
 * What an order's payments charged the buyer: the sum of them, but for a cash payment that Medusa
 * cancelled before anybody captured it (ADR 0168). Medusa does so when the order changes before its
 * cash is recorded, and asks for the whole of what is owed by then in a new payment. So the two are
 * for the same money, and never add up:
 *
 * - Cancelled once its parcel was booked, as for a piece that came back, the courier collects it all
 *   the same. The larger of the two is what the buyer was charged: a piece back makes the new payment
 *   smaller, and a piece added makes it larger.
 * - Cancelled before the parcel, by an edit in Admin, nobody was ever asked for it.
 *
 * With no payment but such a one, as on a parcel that came back to origin, its amount is what the
 * order was for. Before a parcel it is the order's own total: an edit has moved that, Medusa has no
 * payment for it yet, and it is what the courier will ask for (ADR 0192). An edit that was cut short
 * leaves the payment of before standing, which nobody is ever asked for either.
 */
function chargedBy(
  payments: readonly PaymentRow[],
  parcels: NonNullable<PaymentRows["fulfillments"]>,
  total: Paise
): Paise {
  const sum = (some: readonly PaymentRow[]) =>
    some.reduce((total, { amount }) => total + toPaise(Number(amount)), 0)
  /** When Medusa cancelled a payment that nobody had captured, or none for any other. */
  const replacedAt = ({ captured_at, canceled_at }: PaymentRow) =>
    canceled_at && !captured_at ? new Date(canceled_at) : null
  const isPacked = parcels.some((parcel) => parcel && !parcel.canceled_at)
  const isUncollected = ({ provider_id, captured_at }: PaymentRow) =>
    provider_id === CASH_ON_DELIVERY && !captured_at
  if (!isPacked && payments.every(isUncollected)) return total
  const others = payments.filter((payment) => !replacedAt(payment))
  const collected = payments.filter((payment) => {
    const at = replacedAt(payment)
    return parcels.some(
      (parcel) => at && parcel && !parcel.canceled_at && new Date(parcel.created_at) < at
    )
  })
  return others.length + collected.length === 0
    ? total
    : paise(Math.max(sum(others), sum(collected)))
}

/** What the timeline's steps are read from: the order's own facts in the view. */
type StepFacts = Pick<
  OrderViewDTO,
  "placed_at" | "stage" | "payment_method" | "cod_confirmed_at" | "promise"
>

/** The parcel's three instants, from its fulfilment, each null until it happens. */
type ParcelDates = Readonly<{
  /** When Create shipment made the fulfilment, the label ready: the parcel is packed. */
  packed_at: string | null
  shipped_at: string | null
  delivered_at: string | null
}>

/** A fulfilment's instants as Query reads them. */
type FulfilmentDates = Pick<FulfilmentRow, "created_at" | "shipped_at" | "delivered_at">

/** The parcel that the buyer follows, with its shipment when the store booked it, and its way back. */
type FollowedParcel = Readonly<{
  shipment: ParcelShipmentRow | null
  fulfilment: FulfilmentRow | null
  way_back: WayBack | null
}>

/**
 * Of an order's parcels, the one that says where the order stands (ADR 0206): one that was delivered,
 * or else one that is still on its way out, or else one that is coming back, or else one that is back.
 * Of two that say the same, the newer. A parcel is a fulfilment that the operator hasn't cancelled, with
 * its shipment, or without one when it was made on Medusa's manual provider.
 */
function parcelOf(
  shipments: readonly ParcelShipmentRow[],
  rows: readonly (FulfilmentRow | null)[]
): FollowedParcel {
  const madeAt = ({ fulfilment }: { fulfilment: FulfilmentRow }) =>
    new Date(fulfilment.created_at).getTime()
  const turnOf = ({ fulfilment, way_back }: { fulfilment: FulfilmentRow } & FollowedParcel) =>
    way_back ? (way_back === "returned" ? 3 : 2) : fulfilment.delivered_at ? 0 : 1
  const [first] = rows
    .flatMap((fulfilment) => {
      if (!fulfilment || fulfilment.canceled_at) return []
      const shipment = shipmentOf(shipments, fulfilment)
      return [{ shipment, fulfilment, way_back: shipment && wayBackOf(shipment, fulfilment) }]
    })
    .sort((a, b) => turnOf(a) - turnOf(b) || madeAt(b) - madeAt(a))
  return first ?? { shipment: null, fulfilment: null, way_back: null }
}

/**
 * Where the order stands: cancelled once the operator cancels it; placed until Create shipment;
 * packed once Medusa holds the parcel's fulfilment, the label ready by then; on its way from its
 * shipped instant; delivered from its delivered instant, which the operator's own Mark as
 * delivered sets. A parcel that the courier couldn't deliver is coming back, and then back,
 * whatever its dates say.
 */
export function orderStage(
  order: Readonly<{ status: string }>,
  fulfilment: FulfilmentDates | null,
  wayBack: WayBack | null = null
): OrderStage {
  if (order.status === "canceled") return "cancelled"
  if (!fulfilment) return "placed"
  if (wayBack) return wayBack
  if (fulfilment.delivered_at) return "delivered"
  if (fulfilment.shipped_at) return "shipped"
  return "packed"
}

/**
 * The timeline's steps: placed, on the IST day the order was placed; for cash on delivery, the
 * phone confirmation, done on the IST day the operator recorded it; then packed, on its way and at
 * your door, each done on the IST day of its fulfilment instant and until then expected by the
 * promise's dispatch day and window. The last step with a day is done and so is every step before
 * it, so a parcel marked delivered before it was marked shipped reads as delivered, its way
 * undated; the step after is the current one, and an order that won't arrive has none.
 */
export function orderSteps(facts: StepFacts, dates: ParcelDates): OrderViewStepDTO[] {
  const { promise } = facts
  const dispatch = promise ? { from: promise.dispatch_by, to: promise.dispatch_by } : null
  const dayOf = (instant: string | null) => (instant ? istDate(new Date(instant)) : null)
  const steps: Omit<OrderViewStepDTO, "state">[] = [
    { step: "placed", done_on: dayOf(facts.placed_at), expected: null },
    ...(facts.payment_method === "cod"
      ? [{ step: "confirmed" as const, done_on: dayOf(facts.cod_confirmed_at), expected: null }]
      : []),
    { step: "packed", done_on: dayOf(dates.packed_at), expected: dispatch },
    { step: "shipped", done_on: dayOf(dates.shipped_at), expected: dispatch },
    {
      step: "delivered",
      done_on: dayOf(dates.delivered_at),
      expected: promise ? { from: promise.window_start, to: promise.window_end } : null,
    },
  ]
  const lastDone = steps.reduce((last, step, index) => (step.done_on ? index : last), -1)
  const current = wontArrive(facts.stage) ? -1 : lastDone + 1
  return steps.map((step, index) =>
    index <= lastDone
      ? { ...step, state: "done", expected: null }
      : { ...step, state: index === current ? "current" : "upcoming" }
  )
}

// Until lesson 95 a cash order was paid through Medusa's own system provider (ADR 0008), and an
// order placed then keeps it.
const SYSTEM_PROVIDER = "pp_system_default"

/**
 * A payment as paymentMethodOf reads it. No field of it is optional, so a row typed by hand names
 * each, and PAYMENT_METHOD_FIELDS fetches them.
 */
export type MethodPayment = Readonly<{
  provider_id: string
  data: unknown
  refunds: readonly (Readonly<{ status: string; created_at: Date | string }> | null)[]
}>

/** An order as the read of its way to pay needs it: what `paidForOrder` reads, and its payments. */
export type PaidOrder<Payment extends MethodPayment> = PaymentCollections<Payment> &
  Readonly<{ id: string; created_at: Date | string; metadata: unknown }>

/**
 * How the order was paid, from the provider of the payment that paid for it. An order in cash can hold
 * a payment online too, which another attempt took. Read as prepaid, its parcel would leave with
 * nothing for the courier to collect. An order with no payment of its own is half made
 * (`CONTEXT.md`), and goes by the payments it has, so that its page still opens. Create shipment
 * refuses one.
 *
 * An order with a payment online of its own was paid online, whatever else it holds: Mark as paid
 * writes down what an edit added through Medusa's system provider, and read as cash, the courier
 * would collect the whole order a second time (ADR 0192). Alone, that provider is an old cash order's.
 */
export function paymentMethodOf(order: PaidOrder<MethodPayment>): PaymentProvider {
  const paying = payingPayments(order)
  const providerIds = (paying.length > 0 ? paying : paymentRows(order)).map(
    (payment) => payment.provider_id
  )
  const method =
    PAYMENT_PROVIDERS.find((provider) => providerIds.includes(PAYMENT_PROVIDER_IDS[provider])) ??
    (providerIds.includes(SYSTEM_PROVIDER) ? "cod" : undefined)
  if (!method) {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      `Order ${order.id} was paid through no provider of the store's`
    )
  }
  return method
}

type AddressRow = Readonly<{
  first_name?: string | null
  last_name?: string | null
  address_1?: string | null
  address_2?: string | null
  city?: string | null
  province?: string | null
  postal_code?: string | null
  phone?: string | null
  metadata?: Record<string, unknown> | null
}>

/** An order's address in the shared shape, the landmark from its metadata (ADR 0099). */
export function orderAddress(address: AddressRow): AddressLike {
  const landmark = address.metadata?.["landmark"]
  return {
    first_name: address.first_name ?? "",
    last_name: address.last_name ?? "",
    address_1: address.address_1 ?? "",
    address_2: address.address_2 ?? "",
    landmark: typeof landmark === "string" && landmark !== "" ? landmark : null,
    city: address.city ?? "",
    province: address.province ?? "",
    postal_code: address.postal_code ?? "",
    phone: address.phone ?? "",
  }
}
