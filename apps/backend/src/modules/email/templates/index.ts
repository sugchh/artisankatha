import type { z } from "@medusajs/framework/zod"

import { emailCheck } from "./email-check"
import { googleJoined } from "./google-joined"
import { orderCancelled } from "./order-cancelled"
import { orderConfirmed } from "./order-confirmed"
import { orderShipped } from "./order-shipped"
import { ownerNewOrder } from "./owner-new-order"
import { paymentRefundedUnavailable } from "./payment-refunded-unavailable"
import { refundInitiated } from "./refund-initiated"
import type { EmailContent } from "./render"

// The templates, by name. The provider renders an email from a notification's `template` and
// `data` on every send, so a resend picks up a fixed template. Each template parses that stored
// data first, and passes it on only as React's text or a plain attribute, which React escapes:
// never into React Email's Markdown, which writes HTML it doesn't clean. The delivered email joins
// them with slice 73.

export type EmailTemplate<Data> = Readonly<{
  data: z.ZodType<Data>
  compose(data: Data): EmailContent
}>

/** Templates by name, as the provider reads them. */
export type EmailTemplates = Readonly<Record<string, EmailTemplate<unknown>>>

export const EMAIL_TEMPLATES = {
  "email-check": emailCheck,
  "google-joined": googleJoined,
  "order-cancelled": orderCancelled,
  "order-confirmed": orderConfirmed,
  "order-shipped": orderShipped,
  "owner-new-order": ownerNewOrder,
  "payment-refunded-unavailable": paymentRefundedUnavailable,
  "refund-initiated": refundInitiated,
} as const satisfies EmailTemplates

export type EmailTemplateName = keyof typeof EMAIL_TEMPLATES

/**
 * The data a template's sender passes, as its schema reads it: an object, kept on the
 * notification's row.
 */
export type EmailData<Name extends EmailTemplateName> = z.input<
  (typeof EMAIL_TEMPLATES)[Name]["data"]
> &
  Record<string, unknown>
