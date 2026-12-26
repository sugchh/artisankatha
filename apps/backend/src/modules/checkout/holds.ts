import {
  HOLDS_AN_HOUR,
  PAYMENT_HOLD_MINUTES,
  type AttemptEndReason,
  type PaymentAttemptStatus,
  type PaymentProvider,
} from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

import { z } from "@medusajs/framework/zod"

import { Refusal, pieceGone } from "../../lib/errors"
import { findWarehouseId } from "../../lib/warehouse"
import { CHECKOUT_MODULE } from "./index"
import type CheckoutModuleService from "./service"

// The payment hold as every check of stock reads it (ADR 0137): an attempt holds its `hold_lines`
// while it is `active` or `settling` and its deadline is ahead. Expiry is the comparison itself, so
// no job has to release a hold. Only a handful of attempts are live at once, so the lines are summed
// in memory, per inventory item, leaving out the viewer's own cart: the holder sees their own hold
// as theirs, and a new start never counts the cart's earlier attempt against the pieces it holds.

// The `hold_lines` column: the stock the attempt holds, one line for each inventory item. A row
// that doesn't read as this is refused, never read as holding less: a hold may understate what is
// free, never overstate it.
const HoldLines = z.object({
  lines: z.array(z.object({ inventory_item_id: z.string().min(1), quantity: z.int().positive() })),
})

type HoldLine = z.output<typeof HoldLines>["lines"][number]

/** The units each inventory item has in other shoppers' live holds. */
export type HoldsByItem = Readonly<Record<string, number>>

/** What a bag needs of one inventory item: its units, and whether the piece may be ordered past its stock. */
export type StockNeed = Readonly<{
  inventory_item_id: string
  quantity: number
  allow_backorder: boolean
}>

/** The hold lines as the json column keeps them. */
export function holdLinesColumn(lines: readonly HoldLine[]): z.output<typeof HoldLines> {
  return HoldLines.parse({ lines })
}

/** The columns of an attempt the hold arithmetic reads. */
export type HoldSource = Readonly<{
  cart_id: string
  status: PaymentAttemptStatus
  expires_at: Date | string
  hold_lines: unknown
}>

/** The statuses in which an attempt's hold counts. */
export const HOLDING_STATUSES: readonly PaymentAttemptStatus[] = ["active", "settling"]

export function isLiveHold(attempt: Pick<HoldSource, "status" | "expires_at">, now: Date): boolean {
  return (
    HOLDING_STATUSES.includes(attempt.status) &&
    new Date(attempt.expires_at).getTime() > now.getTime()
  )
}

/**
 * The payment online that is open among these attempts, whose hold runs, or null: the one that ends last,
 * as when a late payment took its pieces again beside a newer hold. A cash order that is being placed is
 * none, since nobody can finish it (ADR 0204).
 */
export function openPayment<
  Attempt extends Pick<HoldSource, "status" | "expires_at"> &
    Readonly<{ provider: PaymentProvider }>,
>(attempts: readonly Attempt[], now: Date): Attempt | null {
  const endsAt = ({ expires_at }: Attempt) => new Date(expires_at).getTime()
  return (
    attempts
      .filter((attempt) => attempt.provider === "razorpay" && isLiveHold(attempt, now))
      .sort((a, b) => endsAt(b) - endsAt(a))[0] ?? null
  )
}

// The hold allowance (ADR 0137): an account takes at most three holds an hour that go unpaid, so
// "Try paying again" and a bag changed while paying still work, while one shopper holds the pieces
// for at most thirty minutes of any hour, however often they press Pay. A hold counts from its
// start, its deadline less the hold's minutes, while it holds, lapses or is replaced; one a
// payment reached was paid for, and one given up before its order existed failed on the store's
// side. The three are asked for a payment online alone: cash has a limit of its own (ADR 0195).
export const HOLD_ALLOWANCE = { holds: HOLDS_AN_HOUR, minutes: 60 } as const

const MINUTE_MS = 60_000

/** The columns of an attempt the hold allowance reads. */
export type AllowanceSource = Readonly<{
  status: PaymentAttemptStatus
  end_reason: AttemptEndReason | null
  late: boolean
  expires_at: Date | string
}>

/** When an attempt's hold started: its deadline less the hold's minutes. */
export function holdStart({ expires_at }: Pick<AllowanceSource, "expires_at">): number {
  return new Date(expires_at).getTime() - PAYMENT_HOLD_MINUTES * MINUTE_MS
}

/** When each hold started that nobody paid for: it holds, lapsed or was replaced. */
export function unpaidHoldStarts(attempts: readonly AllowanceSource[]): number[] {
  return attempts
    .filter(
      (attempt) =>
        !attempt.late &&
        (attempt.status === "active" ||
          (attempt.status === "expired" && attempt.end_reason !== "abandoned"))
    )
    .map(holdStart)
}

/**
 * When an allowance of so many in so many minutes has room again, or null while it has some: once the
 * one that fills it is that old, the third newest of three.
 */
export function roomAgain(
  times: readonly number[],
  allowance: Readonly<{ count: number; minutes: number }>,
  now: Date
): Date | null {
  const windowMs = allowance.minutes * MINUTE_MS
  const filling = times.filter((time) => time > now.getTime() - windowMs).sort((a, b) => b - a)[
    allowance.count - 1
  ]
  return filling === undefined ? null : new Date(filling + windowMs)
}

/** The whole seconds from now until an instant ahead. */
export const secondsUntil = (instant: Date, now: Date) =>
  Math.ceil((instant.getTime() - now.getTime()) / 1000)

/** The whole seconds until the hold allowance has a hold free again: nought when it has one now. */
export function holdAllowanceWait(attempts: readonly AllowanceSource[], now: Date): number {
  const { holds: count, minutes } = HOLD_ALLOWANCE
  const free = roomAgain(unpaidHoldStarts(attempts), { count, minutes }, now)
  return free ? secondsUntil(free, now) : 0
}

/** Reads every attempt whose hold started within the allowance's hour: the live holds and the ones the allowance counts. */
export function readAllowanceAttempts(checkout: CheckoutModuleService, now: Date) {
  return checkout.listPaymentAttempts({
    status: [...HOLDING_STATUSES, "expired"],
    expires_at: {
      $gt: new Date(now.getTime() - (HOLD_ALLOWANCE.minutes - PAYMENT_HOLD_MINUTES) * MINUTE_MS),
    },
  })
}

/** The lines a row's json column holds. A row that doesn't read as hold lines is a fault to see. */
export function holdLinesOf(value: unknown): HoldLine[] {
  const parsed = HoldLines.safeParse(value)
  if (!parsed.success) {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      "A payment attempt holds hold lines that can't be read"
    )
  }
  return parsed.data.lines
}

type HoldReadOptions = Readonly<{ now: Date; viewerCartId?: string | null }>

/** The units each inventory item has in other shoppers' live holds. */
export function sumHoldLines(
  attempts: readonly HoldSource[],
  options: HoldReadOptions
): HoldsByItem {
  const held: Record<string, number> = {}
  for (const attempt of attempts) {
    if (!isLiveHold(attempt, options.now)) continue
    if (options.viewerCartId && attempt.cart_id === options.viewerCartId) continue
    for (const line of holdLinesOf(attempt.hold_lines)) {
      held[line.inventory_item_id] = (held[line.inventory_item_id] ?? 0) + line.quantity
    }
  }
  return held
}

/** Reads the live holds of other shoppers from the table, keyed by inventory item. */
export async function readLiveHolds(
  checkout: CheckoutModuleService,
  options: HoldReadOptions
): Promise<HoldsByItem> {
  const attempts = await checkout.listPaymentAttempts({
    status: [...HOLDING_STATUSES],
    expires_at: { $gt: options.now },
  })
  return sumHoldLines(attempts, options)
}

type ClaimStockInput = Readonly<{
  cart_id: string
  needs: readonly StockNeed[]
  now: Date
}>

// The hold check and the hold lines in one place, for the start and for a late payment that takes
// its pieces again. The caller holds the inventory keys (the bare inventory item ids: the keys
// Medusa's reserveInventoryStep locks), and this reads the store's warehouse, its levels and other
// shoppers' live holds and asks whether every need fits. All or nothing: the first need that
// doesn't fit refuses the whole claim, `temporarily_reserved` when stock is there but other
// shoppers hold it, `insufficient_inventory` when it isn't, which says whether any is left. A piece that
// may be ordered past its stock always fits.
export async function claimStock(
  container: MedusaContainer,
  input: ClaimStockInput
): Promise<HoldLine[]> {
  if (input.needs.length === 0) return []
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const checkout = container.resolve<CheckoutModuleService>(CHECKOUT_MODULE)
  const warehouseId = await findWarehouseId(query)
  if (!warehouseId) {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      "The store has no warehouse: run setup-store"
    )
  }
  const [{ data: levels }, held] = await Promise.all([
    query.graph({
      entity: "inventory_level",
      fields: ["inventory_item_id", "stocked_quantity", "reserved_quantity"],
      filters: {
        inventory_item_id: input.needs.map((need) => need.inventory_item_id),
        location_id: warehouseId,
      },
    }),
    readLiveHolds(checkout, { now: input.now, viewerCartId: input.cart_id }),
  ])
  for (const need of input.needs) {
    if (need.allow_backorder) continue
    const level = levels.find((candidate) => candidate.inventory_item_id === need.inventory_item_id)
    const onHand = level ? Number(level.stocked_quantity) - Number(level.reserved_quantity) : 0
    const others = held[need.inventory_item_id] ?? 0
    if (onHand - others >= need.quantity) continue
    if (onHand >= need.quantity) throw new Refusal("temporarily_reserved")
    throw onHand > 0 ? new Refusal("insufficient_inventory") : pieceGone()
  }
  return input.needs.map(({ inventory_item_id, quantity }) => ({ inventory_item_id, quantity }))
}

/**
 * Runs `job` while holding the inventory keys of the needs, the keys reserveInventoryStep takes. The
 * store's lock provider takes them in one order for every caller (ADR 0167).
 */
export async function underInventoryLocks<T>(
  container: MedusaContainer,
  needs: readonly StockNeed[],
  job: () => Promise<T>
): Promise<T> {
  const keys = [...new Set(needs.map((need) => need.inventory_item_id))]
  if (keys.length === 0) return job()
  return container.resolve(Modules.LOCKING).execute(keys, job)
}
