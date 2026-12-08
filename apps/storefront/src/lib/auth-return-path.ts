import type { RegisterRefusal } from "@/lib/register-form"

// Where Register returns to once the account is made: only a path on this site survives, so a
// crafted link can't send a new shopper to another site. Anything else, and Sign in's and
// Register's own paths, which would start again, return to the account.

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

/** A path with the return path in its query. The account, where Register returns by default, needs none. */
function withReturnTo(path: string, returnTo: string, query: Record<string, string>): string {
  const params = new URLSearchParams(query)
  if (returnTo !== ACCOUNT) params.set("next", returnTo)
  return params.size > 0 ? `${path}?${params}` : path
}

/** Register with a refusal's key, keeping the path to return to. */
export function registerRefusedPath(refusal: RegisterRefusal, returnTo: string): string {
  return withReturnTo("/register", returnTo, { error: refusal })
}
