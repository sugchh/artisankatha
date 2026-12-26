import { z } from "zod"

import { isEmail, normalizeEmail } from "../auth"

// Sign in's body, as the backend parses it before any password is checked (ADR 0093). The email
// comes out trimmed and in lower case, as Register keeps it, so one address counts as one email
// in the limit and finds one sign-in. The password stays as typed: its spaces are part of it.
export const SignInBody = z.object({
  email: z.string().transform(normalizeEmail).pipe(z.string().min(1)),
  password: z.string(),
})

export type SignInBodyOutput = z.output<typeof SignInBody>

// Forgot's body on the store's own reset route at Medusa's path (ADR 0131): the email a link is
// asked for, lowercased as Register keeps it, so the request finds the one sign-in. The answer is
// the same whatever the email.
export const PasswordResetBody = z.object({
  identifier: z
    .string()
    .transform(normalizeEmail)
    .refine(isEmail, "Enter an email, like name@example.com."),
})

export type PasswordResetBodyOutput = z.output<typeof PasswordResetBody>

/** The action Forgot's security check runs as, which the backend's check asks Cloudflare for (ADR 0135). */
export const FORGOT_TURNSTILE_ACTION = "forgot_password"

// Reset's body on the store's own save route: the new password as typed. The email is the link's.
export const NewPasswordBody = z.object({ password: z.string() })

export type NewPasswordBodyOutput = z.output<typeof NewPasswordBody>

// What the backend says of a password link inside its 15 minutes, on a read that never spends it
// (ADR 0215): it still saves a password, a password was saved since it was sent, or a newer link took
// its place. Any other link is refused, 401.
export const PasswordLinkResponse = z.object({ link: z.enum(["live", "used", "replaced"]) })

export type PasswordLinkDTO = z.output<typeof PasswordLinkResponse>

/** How long a password link works: Medusa's reset token lives 15 minutes. */
export const PASSWORD_LINK_MINUTES = 15

/** The storefront's page a password link opens. The token follows it as one more segment. */
export const RESET_LINK_PATH = "/reset-password"
