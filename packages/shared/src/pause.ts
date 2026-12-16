import { formatDayWithWeekday, type IsoDate } from "./dates"

/**
 * What a shopper is told of the store switches: whether ordering is paused, and the day it reopens.
 */
export type PauseSwitches = Readonly<{ ordering_paused: boolean; paused_until: IsoDate | null }>

/**
 * The pause notice, the one sentence of every place that shows a pause, or null while ordering is
 * open: "Checkout is paused until Monday 12 October." while the day it reopens is today or later,
 * and "Checkout is paused for now." with no day or one gone by, so nobody reads a day that has
 * passed. `today` is the IST day the sentence is written on.
 */
export function pauseNotice(
  { ordering_paused, paused_until }: PauseSwitches,
  today: IsoDate
): string | null {
  if (!ordering_paused) return null
  return paused_until && paused_until >= today
    ? `Checkout is paused until ${formatDayWithWeekday(paused_until)}.`
    : "Checkout is paused for now."
}
