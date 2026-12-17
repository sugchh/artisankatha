import type { SignInRefusal } from "@/lib/password-form"
import type { RegisterRefusal } from "@/lib/register-form"

// Where Sign in and Register return to (ADR 0092): only a path on this site survives, so a crafted
// link can't send a shopper to another site once they are signed in. Anything else, and Sign in's
// and Register's own paths, which would start again, return to the account.

const ACCOUNT = "/account"
// A made-up origin to read a path against: a path that leaves it leaves this site too.
const ORIGIN = "https://storefront.invalid"

/** The path to return to: the one asked for when it is this site's, else the account. */
export function safeReturnPath(value: string | null | undefined): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
    return ACCOUNT
  }
  try {
    const parsed = new URL(value, ORIGIN)
    // The parser drops dot segments, so "/.//elsewhere" reads as "//elsewhere": the cleaned path
    // is checked again, since a path that starts with // names another site.
    const { pathname } = parsed
    if (parsed.origin !== ORIGIN || pathname.startsWith("//")) return ACCOUNT
    if (/^\/(?:login|register)(?:\/|$)/.test(pathname)) return ACCOUNT
    return `${pathname}${parsed.search}${parsed.hash}`
  } catch {
    return ACCOUNT
  }
}

/**
 * A path with the return path in its query. The account, where both return by default, needs none.
 */
function withReturnTo(path: string, returnTo: string, query: Record<string, string>): string {
  const params = new URLSearchParams(query)
  if (returnTo !== ACCOUNT) params.set("next", returnTo)
  return params.size > 0 ? `${path}?${params}` : path
}

/** Register with a refusal's key, keeping the path to return to. */
export function registerRefusedPath(refusal: RegisterRefusal, returnTo: string): string {
  return withReturnTo("/register", returnTo, { error: refusal })
}

/**
 * Sign in with a refusal's key, by default a Google sign-in that didn't finish, keeping the path to
 * return to. Its arguments come in the old store's order, the other way round from Register's, as
 * the old test calls it.
 */
export function signInRefusedPath(returnTo: string, refusal: SignInRefusal = "google"): string {
  return withReturnTo("/login", returnTo, { error: refusal })
}

/** Continue with Google's link: /login/google, keeping the path to return to (ADR 0134). */
export function googleStartPath(returnTo: string): string {
  return withReturnTo("/login/google", returnTo, {})
}

/** Register, keeping the path to return to once the account is made. */
export function registerPath(returnTo: string): string {
  return withReturnTo("/register", returnTo, {})
}

/** Sign in, returning to a page that needs the session once the shopper is signed in. */
export function signInPath(returnTo: string): string {
  return withReturnTo("/login", returnTo, {})
}

/** /login/ended, which looks at the session again, keeping the path to return to (ADR 0094). */
export function recheckSessionPath(returnTo: string): string {
  return withReturnTo("/login/ended", returnTo, {})
}

// The query that tells Sign in /login/ended dropped the session.
const SESSION_ENDED = { session: "ended" } as const

/** Sign in after /login/ended dropped the session, saying so, keeping the path to return to. */
export function signInAgainPath(returnTo: string): string {
  return withReturnTo("/login", returnTo, SESSION_ENDED)
}

/** Whether Sign in's address says /login/ended dropped the session. */
export function sessionEndedIn(query: Record<string, string | string[] | undefined>): boolean {
  const value = query.session
  return (Array.isArray(value) ? value[0] : value) === SESSION_ENDED.session
}

/** Where Checkout goes: the checkout signed in, else Sign in, which returns there. */
export function checkoutPath(signedIn: boolean): string {
  return signedIn ? "/checkout" : signInPath("/checkout")
}
