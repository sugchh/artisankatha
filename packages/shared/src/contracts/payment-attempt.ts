import { z } from "zod"

// The body of POST /store/carts/:id/payment-attempts, the backend's route that places a cash order
// in one request (ADR 0100). The total is the one the checkout page showed: the backend refuses the
// order when the cart now comes to another. Paying online joins this route with the payment hold
// (slice 58).
export const PaymentAttemptBody = z.strictObject({
  provider: z.literal("cod"),
  total_paise: z.int().nonnegative(),
})

export type PaymentAttemptBody = z.output<typeof PaymentAttemptBody>

// The security check's token travels under this header, on the cash order's request and on
// Register's and Forgot's, each solved for its own action (ADR 0135). An action is what the
// widget ran as, which Cloudflare's answer names: letters, digits, _ and -, 32 at most.
export const TURNSTILE_TOKEN_HEADER = "x-turnstile-token"
export const COD_TURNSTILE_ACTION = "cod_placement"

/** What the route answers: the order the cart became. */
export type PaymentAttemptAnswer = Readonly<{ order: Readonly<{ id: string }> }>
