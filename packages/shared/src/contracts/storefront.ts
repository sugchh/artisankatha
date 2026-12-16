import { z } from "zod"

import { isoDate } from "./days"

// What GET /store/storefront answers: what every page of the shop needs from the store's own
// record, its name and whether ordering is paused, with the day it reopens. The storefront keeps it
// under the `settings` tag, which a change to the store drops.
export const StorefrontResponse = z.object({
  store: z.object({
    name: z.string(),
    ordering_paused: z.boolean(),
    paused_until: isoDate.nullable(),
  }),
})

export type StorefrontDTO = z.infer<typeof StorefrontResponse>
