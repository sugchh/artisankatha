import type { NextRequest } from "next/server"
import { z } from "zod"

import { safeReturnPath, signInAgainPath, signInPath } from "@/lib/auth-return-path"
import { bearer, readSession, type Session } from "@/lib/data/session"
import { clearSessionToken } from "@/lib/medusa/cookies"
import { isUnauthorized, readStore, storePath } from "@/lib/medusa/request"

// GET /login/ended (ADR 0094): where every page that needs the shopper sends one it can't name.
// The handler looks at the session again: Medusa still takes it, and the shopper goes back to the
// page; Medusa refuses it, and the handler drops the session cookie, which a page can't do while
// it renders, then Sign in says so; no session, or no answer from Medusa, and Sign in. Each way
// keeps the way back. A link from another site can't sign a shopper out, since only Medusa's own
// refusal drops the cookie, and the bag stays.
//
// Pages send the shopper here, never straight to Sign in, because Next.js's router keeps a page it
// has shown, redirect and all: once Sign in sets the cookie and returns to that page, the router
// replays the old redirect. A route handler's answer is never kept, so it is always asked again.

export async function GET(request: NextRequest): Promise<Response> {
  const returnTo = safeReturnPath(request.nextUrl.searchParams.get("next"))
  const session = await readSession()
  const answer = session ? await medusaAnswer(session) : "none"
  if (answer === "refused") {
    await clearSessionToken()
    return seeOther(signInAgainPath(returnTo))
  }
  return seeOther(answer === "taken" ? returnTo : signInPath(returnTo))
}

/** What Medusa answers for the customer a session's token names: taken, refused, or none. */
async function medusaAnswer(session: Session): Promise<"taken" | "refused" | "none"> {
  try {
    await readStore(z.unknown(), storePath`/store/customers/me`, undefined, bearer(session))
    return "taken"
  } catch (error) {
    return isUnauthorized(error) ? "refused" : "none"
  }
}

/**
 * A 303 to a path on this site, never stored, as the answer belongs to one shopper. The Location is
 * the path alone: the browser reads it against the address it asked, which a server behind a proxy
 * doesn't know.
 */
function seeOther(path: string): Response {
  return new Response(null, {
    status: 303,
    headers: { location: path, "cache-control": "no-store" },
  })
}
