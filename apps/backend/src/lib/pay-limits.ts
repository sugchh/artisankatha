import { createHash } from "node:crypto"

import {
  BUSINESS,
  CASH_ON_DELIVERY,
  PAYMENT_HOLD_MINUTES,
  RAZORPAY,
  fitsOneOnlineOrder,
  normalizeIndianMobile,
  readOrderMeta,
  type PaymentProvider,
} from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { CHECKOUT_MODULE } from "../modules/checkout"
import { REFUND_ATTEMPT_STATUSES, type PaymentAttemptRow } from "../modules/checkout/attempt"
import { HOLDING_STATUSES, isLiveHold, secondsUntil } from "../modules/checkout/holds"
import {
  LIMITS_LOOK_BACK_MS,
  limitsReached,
  onlineClosed,
  type ClosedUntil,
  type LimitKind,
} from "../modules/checkout/pay-limits"
import type CheckoutModuleService from "../modules/checkout/service"
import { LOGISTICS_MODULE } from "../modules/logistics"
import type LogisticsModuleService from "../modules/logistics/service"
import { currentShipment, type ParcelShipmentRow } from "../modules/logistics/shipping"
import type { CashOrder, CashParcels, CashPayment } from "./cash-owed"
import { now } from "./clock"
import { Refusal } from "./errors"
import { PAYMENT_METHOD_FIELDS, payingPayments } from "./order-view"
import { redisClient } from "./redis"
import { reportFailure } from "./report"

// The limits on what one account can hold, order in cash and have sent back (ADR 0174): what they are
// counted from, their refusals, and the operator's word. The arithmetic is modules/checkout's
// (pay-limits.ts), and the numbers are the business record's.
//
// The start of a payment counts them under the locks of `payLockKeys`, so two presses at once are counted
// one after the other. Only a new press meets them. A payment that is made, or under way, is settled as
// always, and so is an attempt that a second press answers.

/**
 * The customer group whose members meet none of the limits but the pieces of one order: the operator adds
 * an honest shopper to it in Admin (deploy/README.md). No route of the shop writes a group.
 */
export const NO_LIMITS_GROUP = "No payment limits"

/** A new press of Pay or Place order, as the limits read it. */
export type PayPress = Readonly<{
  cart_id: string
  customer_id: string
  provider: PaymentProvider
  /** The pieces in the bag. */
  pieces: number
  /** The mobile number of the bag's delivery address. */
  phone: string
}>

/**
 * The locks a press is counted under: its account's, and for a cash order that of the mobile number it
 * goes to, since two accounts can order to one number at once. A lock's name is a key in Redis, so the
 * number is in it as its hash (ADR 0167).
 */
export function payLockKeys({
  input,
  fresh,
}: Readonly<{
  input: Pick<PayPress, "provider">
  fresh: Pick<PayPress, "customer_id" | "phone">
}>): string[] {
  const account = `hold-allowance:${fresh.customer_id}`
  const number = input.provider === "cod" ? normalizeIndianMobile(fresh.phone) : null
  if (!number) return [account]
  return [account, `cash-orders:${createHash("sha256").update(number).digest("hex")}`]
}

/** Refuses a press that passes one of the limits, and tells the operator of one that fills it. */
export async function refusePastLimits(container: MedusaContainer, press: PayPress): Promise<void> {
  const { cart_id, customer_id, provider } = press
  if (provider === "razorpay" && !fitsOneOnlineOrder(press.pieces)) {
    throw new Refusal("too_many_pieces")
  }
  if (await isLetThrough(container, customer_id)) return
  const at = now()
  const day = await readDay(container, at)
  const attempts = day.filter((one) => one.cart_id === cart_id || one.customer_id === customer_id)
  const cash_orders = provider === "cod" ? await countCashOrders(container, press, day, at) : 0

  const reached = limitsReached({ provider, attempts, cash_orders }, at)
  await Promise.all(reached.map((kind) => tellOnce(container, kind, customer_id)))

  if (provider === "cod") {
    if (cash_orders >= BUSINESS.pay_limits.open_cash_orders) throw new Refusal("cash_orders_open")
    return
  }
  const closed = onlineClosed(attempts, at)
  if (closed) throw new Refusal(closed.reason, { retry_after: secondsUntil(closed.opens_at, at) })
}

/**
 * Whether paying online is closed to an account now, for the checkout to say before a press. It isn't
 * while one of its payments runs, since a press then answers that one.
 */
export async function readOnlineClosed(
  container: MedusaContainer,
  customerId: string
): Promise<ClosedUntil | null> {
  const at = now()
  const day = await readDay(container, at)
  const attempts = day.filter(({ customer_id }) => customer_id === customerId)
  if (attempts.some((one) => one.provider === "razorpay" && isLiveHold(one, at))) return null
  const closed = onlineClosed(attempts, at)
  return closed && !(await isLetThrough(container, customerId)) ? closed : null
}

/** Whether an account has as many cash orders on their way as it can, for the checkout to say too. */
export async function isCashFull(container: MedusaContainer, customerId: string): Promise<boolean> {
  const orders = await readOpenCashOrders(container, { customer_id: customerId, phone: null })
  if (orders.length < BUSINESS.pay_limits.open_cash_orders) return false
  return !(await isLetThrough(container, customerId))
}

/** Whether the operator let the account through. */
async function isLetThrough(container: MedusaContainer, customerId: string): Promise<boolean> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "customer",
    fields: ["groups.name"],
    filters: { id: customerId },
  })
  const { groups } = (data[0] ?? {}) as Readonly<{ groups?: ({ name?: string } | null)[] | null }>
  const wanted = NO_LIMITS_GROUP.toLowerCase()
  return (groups ?? []).some((group) => group?.name?.trim().toLowerCase() === wanted)
}

/** An attempt of the last day, with the account and the mobile number of its bag. */
type DayAttempt = Pick<
  PaymentAttemptRow,
  "id" | "cart_id" | "provider" | "status" | "end_reason" | "late" | "expires_at"
> &
  Pick<PaymentAttemptRow, "last_error" | "refund_taken_at" | "created_at"> &
  Readonly<{ customer_id: string | null; phone: string | null }>

const DAY_COLUMNS = [
  "id",
  "cart_id",
  "provider",
  "status",
  "end_reason",
  "late",
  "expires_at",
  "last_error",
  "refund_taken_at",
  "created_at",
] as const

/**
 * Every attempt of the last day that a limit may count, whosever it is: one whose hold started in it, and
 * one whose payment went back in it. The rows hold no account, so their bags say whose they are.
 */
async function readDay(container: MedusaContainer, at: Date): Promise<DayAttempt[]> {
  const since = new Date(at.getTime() - LIMITS_LOOK_BACK_MS)
  const deadline = { $gt: new Date(since.getTime() + PAYMENT_HOLD_MINUTES * 60_000) }
  const sentBack = [...REFUND_ATTEMPT_STATUSES]
  const attempts = await container
    .resolve<CheckoutModuleService>(CHECKOUT_MODULE)
    .listPaymentAttempts(
      {
        $or: [
          { status: [...HOLDING_STATUSES, "expired", ...sentBack], expires_at: deadline },
          { status: sentBack, refund_taken_at: { $gt: since } },
        ],
      },
      { select: [...DAY_COLUMNS] }
    )
  if (attempts.length === 0) return []
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "cart",
    fields: ["id", "customer_id", "shipping_address.phone"],
    filters: { id: [...new Set(attempts.map(({ cart_id }) => cart_id))] },
  })
  const bags = new Map(data.map((cart) => [cart.id, cart]))
  return attempts.map((attempt) => {
    const bag = bags.get(attempt.cart_id)
    return {
      ...attempt,
      customer_id: bag?.customer_id ?? null,
      phone: bag?.shipping_address?.phone ?? null,
    }
  })
}

const sameNumber = (one: string | null | undefined, number: string | null) =>
  Boolean(number && one && normalizeIndianMobile(one) === number)

/**
 * The cash orders on their way to the account or to the mobile number, the more of the two, with those
 * that another bag is being placed for right now: their orders don't exist yet.
 */
async function countCashOrders(
  container: MedusaContainer,
  { cart_id, customer_id, phone }: PayPress,
  day: readonly DayAttempt[],
  at: Date
): Promise<number> {
  const number = normalizeIndianMobile(phone)
  const orders = await readOpenCashOrders(container, { customer_id, phone: number })
  const made = orders.map(({ metadata }) => readOrderMeta(metadata)?.attempt_id)
  const placing = day.filter(
    (one) =>
      one.provider === "cod" &&
      one.cart_id !== cart_id &&
      isLiveHold(one, at) &&
      !made.includes(one.id)
  )
  const all = [
    ...orders.map((order) => ({ ...order, phone: order.shipping_address?.phone })),
    ...placing,
  ]
  return Math.max(
    all.filter((one) => one.customer_id === customer_id).length,
    all.filter((one) => sameNumber(one.phone, number)).length
  )
}

/** An order as the count of the cash orders on their way reads it. */
type OpenOrder = CashOrder<CashPayment> &
  CashParcels &
  Readonly<{
    id: string
    customer_id?: string | null
    shipping_address?: Readonly<{ phone?: string | null }> | null
  }>

/**
 * The cash orders of an account, or to a mobile number, that are placed and neither delivered, returned
 * to the warehouse nor cancelled. The number is found by its last four digits, since the operator can
 * have written it another way in Admin, and then compared whole.
 */
async function readOpenCashOrders(
  container: MedusaContainer,
  { customer_id, phone }: Readonly<{ customer_id: string; phone: string | null }>
): Promise<OpenOrder[]> {
  const theirs = [
    { customer_id },
    ...(phone ? [{ shipping_address: { phone: { $like: `%${phone.slice(-4)}` } } }] : []),
  ]
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "order",
    fields: [
      "id",
      "status",
      "customer_id",
      "shipping_address.phone",
      ...PAYMENT_METHOD_FIELDS,
      "fulfillments.id",
      "fulfillments.canceled_at",
      "fulfillments.delivered_at",
      "fulfillments.data",
    ],
    filters: { status: ["pending", "requires_action"], $or: theirs },
  })
  const orders = (data as unknown as OpenOrder[]).filter(
    (order) =>
      isPaidInCash(order) &&
      (order.customer_id === customer_id || sameNumber(order.shipping_address?.phone, phone))
  )
  if (orders.length === 0) return []
  const shipments: readonly ParcelShipmentRow[] = await container
    .resolve<LogisticsModuleService>(LOGISTICS_MODULE)
    .listShipments({ order_id: orders.map(({ id }) => id) })
  return orders.filter(
    (order) =>
      !isDelivered(order) && !cameBack(shipments.filter(({ order_id }) => order_id === order.id))
  )
}

function isPaidInCash(order: OpenOrder): boolean {
  const providers = payingPayments(order).map(({ provider_id }) => provider_id)
  return providers.includes(CASH_ON_DELIVERY) && !providers.includes(RAZORPAY)
}

const isDelivered = ({ fulfillments }: CashParcels) =>
  (fulfillments ?? []).some((parcel) => parcel?.delivered_at && !parcel.canceled_at)

/** Whether the order's newest parcel is back at the warehouse. One sent again is on its way again. */
const cameBack = (shipments: readonly ParcelShipmentRow[]) =>
  currentShipment(shipments, []).outcome?.stage === "rto"

/** What the operator reads of each. deploy/README.md says what to do. */
const SENTENCES: Readonly<Record<LimitKind, string>> = {
  unpaid_holds: "An account has held pieces as often as it can in a day, and paid for none of them",
  payments_back:
    "As many of an account's payments as a day allows went back, since the bag had changed",
  cash_orders: "An account, or its mobile number, has as many cash orders on their way as it can",
}

/**
 * Tells the operator of an account at a limit, once a day for each limit, however often it presses. Redis
 * keeps that it was told, by the account's id. A Redis that can't be asked stops nobody's order: the
 * start's locks need it too.
 */
async function tellOnce(
  container: MedusaContainer,
  kind: LimitKind,
  customer_id: string
): Promise<void> {
  const key = `limit-told:${kind}:${customer_id}`
  if (!(await redisClient().set(key, "1", "PX", LIMITS_LOOK_BACK_MS, "NX"))) return
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  reportFailure(logger, "limit_reached", { kind, customer_id }, SENTENCES[kind])
}
