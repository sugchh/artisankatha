import { PASSWORD_PROBLEMS, customerMessage, type PasswordProblem } from "@artisankatha/shared"

// What Sign in says back (ADR 0092). A refusal goes back to Sign in in the address, by its key
// alone, with the page to return to; the email comes back from its cookie for an hour, the
// password never. One sentence answers a wrong password and an email with no account, so the
// words don't say which of the two was wrong. Each key names the field its sentence sits
// under, or none for a sentence above the form. Forgot answers the same whatever the email, and
// Reset's refusals are the shared rule's (ADR 0131).

type Said = Readonly<{ field: "email" | "password" | null; message: string }>

export const SIGN_IN_REFUSALS = {
  invalid_credentials: { field: "password", message: customerMessage("invalid_credentials") },
  // Sign in's limit counts failures in windows of 15 minutes (ADR 0093).
  rate_limited: {
    field: null,
    message: "That's a lot of tries. Wait up to 15 minutes, then try again.",
  },
  // The Admin's email and password, typed into the shop: the email is what to change (ADR 0093).
  admin_email: { field: "email", message: customerMessage("admin_email") },
  // A sign-in whose emailed code was never confirmed: a Register that stopped halfway (ADR 0130).
  not_confirmed: {
    field: null,
    message:
      "You haven't finished creating this account. Create an account again with this email to get a new code.",
  },
  // A Google sign-in that didn't finish, whatever the reason: the words name no service's error,
  // and the shopper can only try again (ADR 0134).
  google: {
    field: null,
    message:
      "We couldn't sign you in with Google. Please try again, or use your email and password.",
  },
  // A Google sign-in with the email of a password account on an address Google doesn't host, which
  // Google can't join to it: the password signs in (ADR 0134).
  account_exists: { field: null, message: customerMessage("account_exists") },
  failed: {
    field: null,
    message: "We couldn't sign you in just now. Please try again in a moment.",
  },
} as const satisfies Record<string, Said>

export type SignInRefusal = keyof typeof SIGN_IN_REFUSALS

/** What Sign in says once /login/ended has dropped a session Medusa refused (ADR 0094). */
export const SESSION_ENDED_NOTICE = {
  title: "You've been signed out.",
  line: "Sign in again to carry on.",
} as const

/** What Sign in says to a shopper whose payment waits on the page that signing in opens (ADR 0204). */
export const PAYMENT_CHECKED_NOTICE = {
  title: "We're checking your payment.",
  line: "Sign in to see your order, and don't pay again.",
} as const

/** The typed email's cookie: its name, and the flags a browser keeps it under for an hour. */
export function typedEmailCookie(siteUrl: string) {
  const https = new URL(siteUrl).protocol === "https:"
  return {
    name: https ? "__Host-ak_email" : "ak_email",
    options: { httpOnly: true, sameSite: "lax", secure: https, path: "/", maxAge: 60 * 60 },
  } as const
}

/** Where Forgot lives, and the page a password link's token is moved to (ADR 0131). */
export const FORGOT_PATH = "/forgot-password"
export const RESET_PATH = "/reset-password"

export const FORGOT_REFUSALS = {
  email_invalid: { field: "email", message: "Enter your email, like name@example.com." },
  // The security check didn't pass (ADR 0135).
  turnstile_failed: { field: null, message: customerMessage("turnstile_failed") },
  rate_limited: {
    field: null,
    message: "That's a lot of tries. Wait up to an hour, then try again.",
  },
  failed: {
    field: null,
    message: "We couldn't send the link just now. Please try again in a moment.",
  },
} as const satisfies Record<string, Said>

export type ForgotRefusal = keyof typeof FORGOT_REFUSALS

/** Forgot with a refusal's key, or with its one answer once the request went. */
export function forgotPath(answer: ForgotRefusal | "sent"): string {
  return answer === "sent" ? `${FORGOT_PATH}?sent=1` : `${FORGOT_PATH}?error=${answer}`
}

const passwordRefusal = (problem: PasswordProblem): Said => ({
  field: "password",
  message: PASSWORD_PROBLEMS[problem],
})

export const RESET_REFUSALS = {
  password_too_short: passwordRefusal("too_short"),
  password_too_long: passwordRefusal("too_long"),
  password_common: passwordRefusal("common"),
  password_contains_email: passwordRefusal("contains_email"),
  failed: {
    field: null,
    message: "We couldn't save your password just now. Please try again in a moment.",
  },
} as const satisfies Record<string, Said>

export type ResetRefusal = keyof typeof RESET_REFUSALS

/** Reset with a refusal's key. */
export function resetRefusedPath(refusal: ResetRefusal): string {
  return `${RESET_PATH}?error=${refusal}`
}

/**
 * The cookie of the password links this browser opened: its name, and the flags a browser keeps it
 * under for a link's 15 minutes. httpOnly, so no script reads a token.
 */
export function resetTokenCookie(siteUrl: string) {
  const https = new URL(siteUrl).protocol === "https:"
  return {
    name: https ? "__Host-ak_reset" : "ak_reset",
    options: { httpOnly: true, sameSite: "lax", secure: https, path: "/", maxAge: 15 * 60 },
  } as const
}

/**
 * How many opened links that cookie holds, and the most characters of one: a browser drops a cookie
 * whole past 4,096 bytes. The longest email makes a token of 633.
 */
export const OPENED_LINKS = 4
export const RESET_TOKEN_MAX = 1_000

/**
 * The cookie of the password links that Save is done with (ADR 0215), under the same flags and for as
 * long: each link's own 15 minutes end before its mark's do.
 */
export function doneLinksCookie(siteUrl: string) {
  const { name, options } = resetTokenCookie(siteUrl)
  return { name: `${name}_done`, options } as const
}
