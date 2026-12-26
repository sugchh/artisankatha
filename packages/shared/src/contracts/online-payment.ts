import { z } from "zod"

import { ONLINE_CLOSED_REASONS } from "../pay-limits"

const Closed = z.object({
  reason: z.enum(ONLINE_CLOSED_REASONS),
  /** When it opens again, within a day. */
  opens_at: z.iso.datetime(),
})

// GET /store/customers/me/online-payment (ADR 0195): whether the signed-in account can pay online now,
// for the checkout to say. `closed` is a limit of a day, null while none stands. `press` is what a press
// would be refused for just now, the pause after three unpaid holds in an hour among them: the checkout
// says it before a press too while no payment is open, and in the words of one that was refused. With
// several, each is the one that ends last. `open_payment` is the account's own payment online whose hold
// runs, whichever bag it is for: a press for another bag is refused until it ends (ADR 0204).
export const OnlinePaymentResponse = z.object({
  closed: Closed.nullable(),
  press: Closed.nullish(),
  open_payment: z.object({ ends_at: z.iso.datetime() }).nullish(),
})

export type OnlinePaymentDTO = z.infer<typeof OnlinePaymentResponse>
