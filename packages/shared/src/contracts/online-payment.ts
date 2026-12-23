import { z } from "zod"

import { ONLINE_CLOSED_REASONS } from "../pay-limits"

// GET /store/customers/me/online-payment (ADR 0174): whether the signed-in account can pay online now,
// for the checkout to say before a press of Pay. `closed` is null while it can.
export const OnlinePaymentResponse = z.object({
  closed: z
    .object({
      reason: z.enum(ONLINE_CLOSED_REASONS),
      /** When it opens again, within a day. */
      opens_at: z.iso.datetime(),
    })
    .nullable(),
})

export type OnlinePaymentDTO = z.infer<typeof OnlinePaymentResponse>
