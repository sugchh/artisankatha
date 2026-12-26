import { z } from "zod"

import { PAYMENT_PROVIDERS } from "../payment"
import { ATTEMPT_END_REASONS, PAYMENT_ATTEMPT_STATUSES, REFUND_REASONS } from "../payment-attempt"
import { PaiseAmount } from "./paise"

// The payment attempt's routes (ADR 0137). POST /store/carts/:id/payment-attempts starts or resumes
// the bag's attempt and its hold, and for cash on delivery places the order in the same request
// (ADR 0100); POST /store/payment-attempts/:id/confirm settles a paid attempt after Razorpay's
// window. Both answer one shape: the attempt, the fields Razorpay's window opens with while a
// prepaid attempt is live, and the order once the attempt became one. A shopper's own session
// authorises every call: a cart with a customer answers that customer alone (ADR 0098).

// The total is the one the checkout page showed: the backend refuses the attempt when the cart now
// comes to another (ADR 0100).
export const PaymentAttemptBody = z.strictObject({
  provider: z.enum(PAYMENT_PROVIDERS),
  total_paise: z.int().nonnegative(),
})

export type PaymentAttemptBody = z.output<typeof PaymentAttemptBody>

// The security check's token travels under this header, on the cash order's request and on
// Register's and Forgot's, each solved for its own action (ADR 0135). An action is what the
// widget ran as, which Cloudflare's answer names: letters, digits, _ and -, 32 at most.
export const TURNSTILE_TOKEN_HEADER = "x-turnstile-token"
export const COD_TURNSTILE_ACTION = "cod_placement"

// What Razorpay's window hands the browser after a payment: the order and payment ids and the HMAC
// that signs them under the key secret (ADR 0010). The confirm route checks the signature, then
// settles; a confirm with none settles on Razorpay's own record of the order.
export const RazorpayCheckoutFields = z.strictObject({
  razorpay_order_id: z.string().min(1).max(64),
  razorpay_payment_id: z.string().min(1).max(64),
  razorpay_signature: z.string().min(1).max(64),
})

export type RazorpayCheckoutFields = z.output<typeof RazorpayCheckoutFields>

export const PaymentAttemptConfirmBody = z.union([RazorpayCheckoutFields, z.strictObject({})])

export type PaymentAttemptConfirmBody = z.output<typeof PaymentAttemptConfirmBody>

// The backend's words for the two confirms that it refuses for what the browser sent, whichever browser
// that is: an attempt that isn't the caller's, or is nobody's, and three fields that Razorpay didn't sign
// for it. The SDK's error keeps a refusal's words and no code, so the storefront tells the two by them
// from a refusal that is the store's own fault, which it reports (ADR 0150).
export const SIGNATURE_REFUSED = "Invalid Razorpay payment signature"
export const attemptNotFound = (id: string) => `Payment attempt with id '${id}' not found`

// What the storefront opens Razorpay's window with: the store's key id, the attempt's Razorpay
// order, its amount in paise and the currency. Present while a prepaid attempt is live; null for
// cash on delivery and once the attempt has ended.
const RazorpayCheckoutOptions = z.object({
  key_id: z.string().min(1),
  order_id: z.string().min(1),
  amount: PaiseAmount,
  currency: z.literal("INR"),
})

export type RazorpayCheckoutOptions = z.output<typeof RazorpayCheckoutOptions>

// `expires_at` is the backend's own deadline, which no browser clock, reload or second press moves;
// `amount_paise` is the one amount charged; `late` marks an attempt whose payment came after its
// deadline and took its pieces again; `order` is set once the attempt became an order. `cart_id` names
// the bag the attempt was for, so the storefront clears its cart cookie only when that bag became the
// order (ADR 0138). `paid` is there while Razorpay holds the attempt's payment and no order is made of it
// yet, as a press of Pay or Place order found it, or the checkout as it opened: nobody is asked to pay
// again (ADR 0196). `unread` is on a confirm's answer when Razorpay couldn't be asked, or the bag is being
// ordered in cash that moment (ADR 0205), so an attempt with no word of a payment may be paid all the same
// (ADR 0203). `refund_reason` says why a payment is given back,
// and is there only once it is (ADR 0190). `refund_delayed` is there while Razorpay hasn't taken the refund
// and the store tries it again (ADR 0200): none of the money has gone.
export const PaymentAttemptResponse = z.object({
  attempt_id: z.string().min(1),
  cart_id: z.string().min(1),
  provider: z.enum(PAYMENT_PROVIDERS),
  status: z.enum(PAYMENT_ATTEMPT_STATUSES),
  end_reason: z.enum(ATTEMPT_END_REASONS).nullable(),
  expires_at: z.iso.datetime(),
  amount_paise: PaiseAmount,
  late: z.boolean(),
  razorpay: RazorpayCheckoutOptions.nullable(),
  order: z.object({ id: z.string().min(1) }).nullable(),
  paid: z.literal(true).optional(),
  unread: z.literal(true).optional(),
  refund_reason: z.enum(REFUND_REASONS).optional(),
  refund_delayed: z.literal(true).optional(),
})

export type PaymentAttemptDTO = z.output<typeof PaymentAttemptResponse>

// GET /store/carts/:id/order (ADR 0203): the order that a bag became, for a page that was drawn from the bag
// and may stand open after it. `paid_attempt` is there while Razorpay holds the bag's payment and no order is
// made of it yet, with `paid` as above. It answers the bag's own customer alone.
export const BagOrderResponse = z.object({
  order: z.object({ id: z.string().min(1) }).nullable(),
  paid_attempt: PaymentAttemptResponse.optional(),
})

export type BagOrderDTO = z.output<typeof BagOrderResponse>
