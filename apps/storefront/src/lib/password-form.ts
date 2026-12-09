import { customerMessage } from "@artisankatha/shared"

// What Sign in says back (ADR 0092). A refusal goes back to Sign in in the address, by its key
// alone, with the page to return to; the email comes back from its cookie for an hour, the
// password never. One sentence answers a wrong password and an email with no account, so the
// words don't say which of the two was wrong. Each key names the field its sentence sits
// under, or none for a sentence above the form. Forgot and Reset join this module with slice 53.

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
  // A sign-in that names no account yet: a Register that stopped halfway (ADR 0089).
  not_confirmed: {
    field: null,
    message: "You haven't finished creating this account. Create an account again with this email.",
  },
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

/** The typed email's cookie: its name, and the flags a browser keeps it under for an hour. */
export function typedEmailCookie(siteUrl: string) {
  const https = new URL(siteUrl).protocol === "https:"
  return {
    name: https ? "__Host-ak_email" : "ak_email",
    options: { httpOnly: true, sameSite: "lax", secure: https, path: "/", maxAge: 60 * 60 },
  } as const
}
