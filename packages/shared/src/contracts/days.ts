import { z } from "zod"

import type * as dates from "../dates"

// The days the contracts carry: a calendar day in IST as `YYYY-MM-DD` (dates.ts), and the delivery
// promise made of three of them, which the PIN code route answers and an order keeps once paid.

/** A calendar day, `YYYY-MM-DD`, read in IST. */
export const isoDate = z.iso.date()

/** The day a parcel leaves by, and the days it should arrive between. */
export const DeliveryPromise = z.object({
  dispatch_by: isoDate,
  window_start: isoDate,
  window_end: isoDate,
}) satisfies z.ZodType<dates.DeliveryPromise>
