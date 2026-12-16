import type { IsoDate } from "@artisankatha/shared"

// What the Ordering panel says (ADR 0126). A day is the date field's own text: `YYYY-MM-DD`, or
// empty for none.

/** What is wrong with the day a pause names, or nothing. */
export function dayProblem(day: string, today: IsoDate): string | undefined {
  return day !== "" && day < today
    ? "That day has passed. Choose a later one, or clear it."
    : undefined
}
