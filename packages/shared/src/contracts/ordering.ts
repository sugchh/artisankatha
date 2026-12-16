import { z } from "zod"

import { istDate } from "../dates"
import type { PauseSwitches } from "../pause"
import { isoDate } from "./days"

// GET and POST /admin/ordering: whether the store takes orders, and while it doesn't, the day a
// shopper reads that it reopens, or none. The day opens nothing by itself. The names are the
// store's metadata's own, as GET /store/storefront answers them.

/** The ordering switch as Admin's form reads it. */
export type OrderingDTO = Readonly<{ ordering: PauseSwitches }>

/**
 * What the form saves. A pause may name the day ordering reopens, today in IST or later, since a
 * shopper reads it. An open store keeps no day, so none waits there for the next pause.
 */
export const OrderingBody = z.discriminatedUnion("ordering_paused", [
  z.strictObject({
    ordering_paused: z.literal(true),
    paused_until: isoDate
      .refine((day) => day >= istDate(new Date()), "a day that hasn't passed")
      .nullable(),
  }),
  z.strictObject({ ordering_paused: z.literal(false) }),
])
export type OrderingBodyOutput = z.output<typeof OrderingBody>
