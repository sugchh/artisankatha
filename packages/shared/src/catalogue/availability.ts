import type { StockNature } from "../vocab/index"

// The states a piece's stock can be in, named once for the backend's catalogue cards and the
// storefront's words. The backend does the sum that feeds it: the stock, less what orders have
// reserved, less what other shoppers hold while they pay (round 3's payment holds, slice 58). This
// reads the result. A piece is temporarily reserved when the viewer can have none of it, but other
// shoppers' holds take the rest, so it comes back if their payments don't complete.

export const AVAILABILITY_STATES = [
  "in_stock",
  "made_to_order",
  "temporarily_reserved",
  "sold_out",
] as const
export type AvailabilityState = (typeof AVAILABILITY_STATES)[number]

export type AvailabilityInput = Readonly<{
  /**
   * The stock, less reservations and other shoppers' holds. It can be below nought. Null when
   * Medusa doesn't count the piece's stock (`sellableCount`), so the piece can always be sold.
   */
  available: number | null
  stock_nature: StockNature | null
  /** The units other shoppers' payment holds take. None when the caller reads the stock alone. */
  held_by_others?: number
}>

export function availabilityStateOf(input: AvailabilityInput): AvailabilityState {
  if (input.available === null || input.available > 0) {
    return input.stock_nature === "made_to_order" ? "made_to_order" : "in_stock"
  }
  const held = input.held_by_others ?? 0
  return held > 0 && input.available + held > 0 ? "temporarily_reserved" : "sold_out"
}

/** A variant's stock settings, as Medusa's Store API and its Query both name them. */
export type StockSettings = Readonly<{
  manage_inventory?: boolean | null
  allow_backorder?: boolean | null
}>

/**
 * How many of a variant the stall can sell now, by the rule Medusa's cart applies (ADR 0076): it
 * counts a variant only when it manages the variant's stock, and lets one that takes backorders go
 * past its stock, so neither has a count. A count the read lost is unknown too, never nought, or
 * the piece would read as sold out (ADR 0077). The storefront's stock line and the backend's
 * catalogue cards both read a variant's stock through this one rule.
 */
export function sellableCount(
  variant: StockSettings,
  counted: number | null | undefined
): number | null {
  if (!variant.manage_inventory || variant.allow_backorder || counted == null) return null
  return Math.max(0, counted)
}
