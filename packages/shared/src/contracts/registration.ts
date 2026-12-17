import { z } from "zod"

import { isEmail, normalizeEmail } from "../auth"

// Register's body, as the backend parses it on Medusa's own POST /auth/customer/emailpass/register
// (ADR 0089). The email comes out trimmed and in lower case, and passes the one email check that
// Register also uses, so the two apps can't disagree on an address. The password stays as typed:
// its spaces are part of it.
export const RegisterBody = z.object({
  email: z
    .string()
    .transform(normalizeEmail)
    .refine(isEmail, "Enter an email, like name@example.com."),
  password: z.string(),
})

export type RegisterBodyOutput = z.output<typeof RegisterBody>

/** The action Register's security check runs as, which the backend's check asks Cloudflare for (ADR 0135). */
export const REGISTER_TURNSTILE_ACTION = "register"

/**
 * The emailed code that proves a new shopper holds the email before the account is made (ADR
 * 0130): the backend's `email-otp` provider keeps these rules, and Register's code step says them.
 * A code is six digits, works for ten minutes and takes five tries; a new one can be asked for a
 * minute after the last, five times an hour.
 */
export const EMAIL_CODE = {
  provider: "email-otp",
  entity_type: "email",
  digits: 6,
  minutes: 10,
  attempts: 5,
  resend_seconds: 60,
  sends_per_hour: 5,
} as const
