import { BUSINESS } from "../business"
import { calendarDaysBetween, formatShortDay, type IsoDate } from "../dates"
import type { StockNature } from "../vocab/index"
import type { AvailabilityState } from "./availability"

// The one badge a card carries (DESIGN.md, "Badges"): at most one, chosen by a fixed priority, in
// sentence case, every word from the store's own data. A card reads the listing's cached stock.
// The count beside a card's price is the stock line's rule (the storefront's statesCount).

/** Which badge applies. Each kind has its own look in DESIGN.md. */
export type BadgeKind =
  "sold_out" | "temporarily_reserved" | "one_of_a_kind" | "assorted" | "made_to_order" | "arrived"
export type Badge = Readonly<{ kind: BadgeKind; label: string }>

/** The facts the rule reads, as a catalogue card carries them. */
export type BadgeInput = Readonly<{
  availability: AvailabilityState
  /** Null when Medusa doesn't count the piece's stock. */
  available_quantity: number | null
  stock_nature: StockNature
  is_assorted: boolean
  /** The arrival batch's day, when the piece is in a batch. */
  arrived_on: IsoDate | null
}>

/** An arrival's words, with its batch's short day: "Arrived 2 Oct". The batch's pill says the same. */
export function arrivalLabel(arrivedOn: IsoDate): string {
  return `Arrived ${formatShortDay(arrivedOn)}`
}

/**
 * The badge for a piece on `today`, or null. Stock first, then one of a kind (a single unassorted
 * piece with one available, never a count of one alone), then an assorted design, then made to
 * order, then an arrival younger than the business record's window, written with the batch's
 * short day, "Arrived 2 Oct".
 */
export function badgeFor(piece: BadgeInput, today: IsoDate): Badge | null {
  if (piece.availability === "sold_out") return { kind: "sold_out", label: "Sold out" }
  if (piece.availability === "temporarily_reserved") {
    return { kind: "temporarily_reserved", label: "Temporarily reserved" }
  }
  if (
    piece.stock_nature === "one_of_a_kind" &&
    !piece.is_assorted &&
    piece.available_quantity === 1
  ) {
    return { kind: "one_of_a_kind", label: "One of a kind" }
  }
  if (piece.is_assorted) return { kind: "assorted", label: "Assorted design" }
  if (piece.stock_nature === "made_to_order") {
    return { kind: "made_to_order", label: "Made to order" }
  }
  if (
    piece.arrived_on !== null &&
    calendarDaysBetween(piece.arrived_on, today) < BUSINESS.merchandising.new_badge_days
  ) {
    return { kind: "arrived", label: arrivalLabel(piece.arrived_on) }
  }
  return null
}
