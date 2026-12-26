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
import type { MedusaContainer, OrderStatus } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { CHECKOUT_MODULE } from "../modules/checkout"
import { REFUND_ATTEMPT_STATUSES, type PaymentAttemptRow } from "../modules/checkout/attempt"
import { HOLDING_STATUSES, isLiveHold, openPayment, secondsUntil } from "../modules/checkout/holds"
import {
  LIMITS_LOOK_BACK_MS,
  hourClosed,
  laterOf,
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
import { closedOfMailbox } from "./closed-accounts"
import { Refusal } from "./errors"
import { accountsOfMailbox } from "./mailbox"
import { PAYMENT_METHOD_FIELDS, payingPayments } from "./order-view"
import { reportFailure } from "./report"
import { notToldYet } from "./report-once"

// The limits on what one shopper can hold, order in cash and have sent back (ADR 0195): what they are
// counted from, their refusals, and the operator's word. The arithmetic is modules/checkout's
// (pay-limits.ts), and the numbers are the business record's. A shopper is a mailbox here: every account
// whose own email reaches it counts (ADR 0210).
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

/** The lock of a mailbox, by its hash (`mailboxKey`), which its payment limits are counted under. */
export const mailboxLock = (mailbox: string) => `hold-allowance:${mailbox}`

/**
 * The locks a press is counted under: its mailbox's, and for a cash order that of the mobile number it
 * goes to, since two shoppers can order to one number at once. A lock's name is a key in Redis, so the
 * mailbox and the number are in it as their hashes (ADR 0167).
 */
export function payLockKeys({
  input,
  fresh,
}: Readonly<{
  input: Pick<PayPress, "provider">
  fresh: Pick<PayPress, "phone"> & Readonly<{ mailbox: string }>
}>): string[] {
  const mailbox = mailboxLock(fresh.mailbox)
  const number = input.provider === "cod" ? normalizeIndianMobile(fresh.phone) : null
  if (!number) return [mailbox]
  return [mailbox, `cash-orders:${createHash("sha256").update(number).digest("hex")}`]
}

/** Refuses a press that passes one of the limits, and tells the operator of one that fills it. */
export async function refusePastLimits(container: MedusaContainer, press: PayPress): Promise<void> {
  const { cart_id, customer_id, provider } = press
  if (provider === "razorpay" && !fitsOneOnlineOrder(press.pieces)) {
    throw new Refusal("too_many_pieces")
  }
  const shopper = await readShopper(container, customer_id)
  // Closed while the press was on its way (ADR 0215).
  if (!shopper.stands) throw new Refusal("sign_in_required")
  if (shopper.let_through) return
  const { accounts } = shopper
  const at = now()
  const day = await readDay(container, at)
  const attempts = day.filter((one) => one.cart_id === cart_id || isOf(accounts, one))
  const whose = { accounts, phone: normalizeIndianMobile(press.phone) }
  const cash_orders =
    provider === "cod" ? await countCashOrders(container, press, whose, day, at) : 0

  const back = provider === "cod" ? await countParcelsBack(container, whose, at) : 0
  const reached: ToldKind[] = limitsReached({ provider, attempts, cash_orders }, at)
  if (reached.length === 0 && back >= PARCELS_BACK.told_from) reached.push("parcels_back")
  await Promise.all(
    reached.map((kind) => tellOnce(container, kind, { ...shopper, customer_id }, back))
  )

  if (provider === "cod") {
    if (cash_orders >= BUSINESS.pay_limits.open_cash_orders) throw new Refusal("cash_orders_open")
    return
  }
  const closed = onlineClosed(attempts, at)
  if (closed) throw new Refusal(closed.reason, { retry_after: secondsUntil(closed.opens_at, at) })
}

/** What the checkout says of paying online for an account, before a press of Pay and for a refused one. */
export type OnlinePaymentNow = Readonly<{
  closed: ClosedUntil | null
  press: ClosedUntil | null
  /** The account's own payment whose hold runs, whichever bag it is for. */
  open: Pick<PaymentAttemptRow, "expires_at"> | null
}>

/**
 * Whether paying online is closed to an account now. `press` is what a new press would be refused for:
 * a limit of a day, or the pause after three unpaid holds in an hour, whichever ends last, so that a press
 * once it is over goes through. The day's limits are the mailbox's and the hour's the account's (ADR 0210).
 * `closed` is the same while a limit of a day stands, but not while one of the account's own payments runs,
 * since a press then answers that one. That payment is `open`: a press for another bag is refused until its
 * hold ends. The checkout says `closed` before a press, and `press` too while nothing is open (ADR 0204).
 */
export async function readOnlineClosed(
  container: MedusaContainer,
  customerId: string
): Promise<OnlinePaymentNow> {
  const at = now()
  const [attempts, { let_through, accounts }] = await Promise.all([
    readDay(container, at),
    readShopper(container, customerId),
  ])
  const day = let_through
    ? null
    : onlineClosed(
        attempts.filter((one) => isOf(accounts, one)),
        at
      )
  const own = attempts.filter((one) => one.customer_id === customerId)
  const press = laterOf<ClosedUntil["reason"]>([day, hourClosed(own, at)])
  const open = openPayment(own, at)
  return { closed: day && !open ? press : null, press, open }
}

/** Whether an account has as many cash orders on their way as it can, for the checkout to say too. */
export async function isCashFull(container: MedusaContainer, customerId: string): Promise<boolean> {
  const { let_through, accounts } = await readShopper(container, customerId)
  if (let_through) return false
  const orders = await readOpenCashOrders(container, { accounts, phone: null })
  return orders.length >= BUSINESS.pay_limits.open_cash_orders
}

/** An account as the limits have it. */
type Shopper = Readonly<{
  /** Whether it is an account: one that is being closed, or was, isn't. */
  stands: boolean
  /** Whether the operator let this account through. It excuses no other account of its mailbox. */
  let_through: boolean
  /** The accounts that count together with it, itself among them (ADR 0210), the closed ones too (ADR 0215). */
  accounts: readonly string[]
  /** Which of them were closed. */
  closed: readonly string[]
}>

async function readShopper(container: MedusaContainer, customerId: string): Promise<Shopper> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "customer",
    fields: ["email", "groups.name"],
    filters: { id: customerId },
  })
  const { email, groups } = (data[0] ?? {}) as Readonly<{
    email?: string | null
    groups?: ({ name?: string } | null)[] | null
  }>
  const wanted = NO_LIMITS_GROUP.toLowerCase()
  const let_through = (groups ?? []).some((group) => group?.name?.trim().toLowerCase() === wanted)
  const [found, closed] = email
    ? await Promise.all([accountsOfMailbox(container, email), closedOfMailbox(container, email)])
    : [[], []]
  return {
    stands: Boolean(email) && !closed.includes(customerId),
    let_through,
    // The account itself counts, whatever its email. The oldest is the first.
    accounts: [...new Set([...found, ...closed, customerId])].sort(),
    closed,
  }
}

/** Whether an attempt or an order is of one of these accounts. */
const isOf = (accounts: readonly string[], { customer_id }: Partial<Placed>) =>
  Boolean(customer_id && accounts.includes(customer_id))

/** An attempt of the last day, with the account and the mobile number of its bag. */
type DayAttempt = Pick<
  PaymentAttemptRow,
  "id" | "cart_id" | "provider" | "status" | "end_reason" | "late" | "expires_at"
> &
  Pick<PaymentAttemptRow, "last_error" | "refund_taken_at" | "created_at"> &
  Placed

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
 * The cash orders on their way to the shopper or to the mobile number, the more of the two, with those
 * that another bag is being placed for right now: their orders don't exist yet.
 */
async function countCashOrders(
  container: MedusaContainer,
  { cart_id }: Pick<PayPress, "cart_id">,
  whose: Whose,
  day: readonly DayAttempt[],
  at: Date
): Promise<number> {
  const orders = await readOpenCashOrders(container, whose)
  const made = orders.map(({ metadata }) => readOrderMeta(metadata)?.attempt_id)
  const placing = day.filter(
    (one) =>
      one.provider === "cod" &&
      one.cart_id !== cart_id &&
      isLiveHold(one, at) &&
      !made.includes(one.id)
  )
  return moreOf([...orders, ...placing], whose)
}

/** How many of these are the shopper's, or go to the mobile number: the more of the two. */
const moreOf = (all: readonly Partial<Placed>[], { accounts, phone }: Whose) =>
  Math.max(
    all.filter((one) => isOf(accounts, one)).length,
    all.filter((one) => sameNumber(one.phone, phone)).length
  )

/** The account that placed an order or an attempt, and the mobile number it goes to. */
type Placed = Readonly<{ customer_id: string | null; phone: string | null }>

/** The accounts whose cash orders count together, and the mobile number, where there is one. */
type Whose = Pick<Shopper, "accounts"> & Pick<Placed, "phone">

/** A cash order as the counts read it. */
type CashOrderRow = CashOrder<CashPayment> &
  CashParcels &
  Readonly<{
    id: string
    customer_id: string | null
    shipping_address?: Readonly<{ phone?: string | null }> | null
  }>

/**
 * The cash orders of these accounts, or to a mobile number. The number is found by its last four digits,
 * since the operator can have written it another way in Admin, and then compared whole.
 */
async function readCashOrders(
  container: MedusaContainer,
  { accounts, phone }: Whose,
  filters: Readonly<{ status?: OrderStatus[]; id?: string[] }>
): Promise<(CashOrderRow & Placed)[]> {
  const theirs = [
    { customer_id: [...accounts] },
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
    filters: { ...filters, $or: theirs },
  })
  return (data as unknown as CashOrderRow[])
    .map((order) => ({ ...order, phone: order.shipping_address?.phone ?? null }))
    .filter(
      (order) => isPaidInCash(order) && (isOf(accounts, order) || sameNumber(order.phone, phone))
    )
}

/** The ones that are placed and neither delivered, returned to the warehouse nor cancelled. */
async function readOpenCashOrders(container: MedusaContainer, whose: Whose) {
  const orders = await readCashOrders(container, whose, { status: ["pending", "requires_action"] })
  if (orders.length === 0) return []
  const shipments: readonly ParcelShipmentRow[] = await container
    .resolve<LogisticsModuleService>(LOGISTICS_MODULE)
    .listShipments({ order_id: orders.map(({ id }) => id) })
  return orders.filter(
    (order) =>
      !isDelivered(order) && !cameBack(shipments.filter(({ order_id }) => order_id === order.id))
  )
}

/**
 * How far back the operator reads of cash parcels that came back, and from how many on an account that is
 * at no limit is told of too. Neither stops a shopper.
 */
const PARCELS_BACK = { days: 90, told_from: 3 } as const

/**
 * The cash parcels that the courier brought back to the warehouse lately, whatever became of their
 * orders since: the shopper's, or those to the mobile number, the more of the two.
 */
async function countParcelsBack(
  container: MedusaContainer,
  whose: Whose,
  at: Date
): Promise<number> {
  const since = new Date(at.getTime() - PARCELS_BACK.days * 24 * 60 * 60_000)
  const back = await container
    .resolve<LogisticsModuleService>(LOGISTICS_MODULE)
    .listShipments({ stage: "rto", last_status_at: { $gt: since } }, { select: ["order_id"] })
  if (back.length === 0) return 0
  const ids = back.map(({ order_id }) => order_id)
  const orders = await readCashOrders(container, whose, { id: [...new Set(ids)] })
  return moreOf(
    ids.flatMap((id) => orders.filter((order) => order.id === id)),
    whose
  )
}

function isPaidInCash(order: CashOrderRow): boolean {
  const providers = payingPayments(order).map(({ provider_id }) => provider_id)
  return providers.includes(CASH_ON_DELIVERY) && !providers.includes(RAZORPAY)
}

const isDelivered = ({ fulfillments }: CashParcels) =>
  (fulfillments ?? []).some((parcel) => parcel?.delivered_at && !parcel.canceled_at)

/** Whether the order's newest parcel is back at the warehouse. One sent again is on its way again. */
const cameBack = (shipments: readonly ParcelShipmentRow[]) =>
  currentShipment(shipments, []).outcome?.stage === "rto"

/**
 * Whether the limits still count something of a closed account (ADR 0215): an attempt of the last day, a cash
 * order on its way, or a cash parcel that came back lately. Nothing new of it can come.
 */
export async function stillCounts(
  container: MedusaContainer,
  { customer_id, closed_at }: Readonly<{ customer_id: string; closed_at: Date | string }>,
  at: Date
): Promise<boolean> {
  if (at.getTime() - new Date(closed_at).getTime() <= LIMITS_LOOK_BACK_MS) return true
  const whose = { accounts: [customer_id], phone: null }
  if ((await readOpenCashOrders(container, whose)).length > 0) return true
  return (await countParcelsBack(container, whose, at)) > 0
}

/** What the operator is told of: a limit that is filled, or an account at none whose parcels come back. */
type ToldKind = LimitKind | "parcels_back"

const parcelsBack = (count: number) =>
  `${count || "No"} cash ${count === 1 ? "parcel" : "parcels"} of theirs came back to the warehouse in the last ${PARCELS_BACK.days} days`

/** What the operator reads of each. deploy/README.md says what to do. */
const SENTENCES: Readonly<Record<ToldKind, (back: number) => string>> = {
  unpaid_holds: () =>
    "An account has held pieces as often as it can in a day, and paid for none of them in time",
  payments_back: () =>
    "As many of an account's payments as a day allows went back, since the bag had changed",
  cash_orders: (back) =>
    `An account, or its mobile number, has as many cash orders on their way as it can. ${parcelsBack(back)}`,
  parcels_back: (back) =>
    `An account, or its mobile number, orders in cash again. ${parcelsBack(back)}`,
}

/**
 * Tells the operator of the account that pressed, however often it or another of its mailbox presses: once
 * a day for each limit they are at, and once a week of parcels that came back. The oldest account stands
 * for the mailbox, and the sentence names them all, so that the operator finds what was counted.
 */
async function tellOnce(
  container: MedusaContainer,
  kind: ToldKind,
  {
    customer_id,
    accounts,
    closed,
  }: Pick<PayPress, "customer_id"> & Pick<Shopper, "accounts" | "closed">,
  back: number
): Promise<void> {
  if (!(await notToldYet(`limit:${kind}:${accounts[0]}`, kind === "parcels_back" ? 7 : 1))) return
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const names = accounts.map((id) => (closed.includes(id) ? `${id} (closed)` : id))
  const together =
    accounts.length > 1 ? `. These accounts of one mailbox count together: ${names.join(", ")}` : ""
  reportFailure(
    logger,
    "limit_reached",
    { kind, customer_id },
    `${SENTENCES[kind](back)}${together}`
  )
}
