import { timingSafeEqual } from "node:crypto"

import type { NextRequest } from "next/server"

import { safeReturnPath, signInRefusedPath } from "@/lib/auth-return-path"
import { takeGoogleSignIn, writeSessionToken } from "@/lib/medusa/cookies"
import { isUnauthorized, refusalCode } from "@/lib/medusa/request"
import { reportFailure } from "@/lib/report"
import { seeOther } from "@/lib/see-other"
import { finishGoogleSignIn, moveBagToCustomer } from "@/lib/sign-in"

// GET /login/google/callback (ADR 0134): where Google sends the shopper back, the redirect URI of
// the store's Google client. The cookie /login/google set is read once and dropped. Its state must
// equal the one Google sent back, compared in constant time, so the callback answers only in the
// browser that started the sign-in: a made-up state, one from another browser and one whose 20
// minutes ran out are refused before any call, and Google's code is never spent for them. Then
// Medusa checks the code with Google, a first sign-in makes the account or joins the password
// account of its email, the token goes into the session cookie, an open bag moves to the account,
// and the answer is a 303 to where the sign-in started. A refusal goes back to Sign in with one
// line: Medusa's own refusal (401) quietly, the Admin's email and a password account's email that
// Google can't join in their own words, anything else reported. A bag that can't move costs the
// sign-in nothing.
export async function GET(request: NextRequest): Promise<Response> {
  const query = request.nextUrl.searchParams
  const started = await takeGoogleSignIn()
  const state = query.get("state")
  const code = query.get("code")
  const returnTo = safeReturnPath(started?.returnTo)
  if (!started || !state || !code || !sameState(started.state, state)) {
    return seeOther(signInRefusedPath(returnTo))
  }

  let token: string
  try {
    token = await finishGoogleSignIn(code, state)
  } catch (error) {
    const code = refusalCode(error)
    if (code === "admin_email" || code === "account_exists") {
      return seeOther(signInRefusedPath(returnTo, code))
    }
    if (!isUnauthorized(error)) reportFailure("google_sign_in_failed", error)
    return seeOther(signInRefusedPath(returnTo))
  }
  await writeSessionToken(token)
  try {
    await moveBagToCustomer(token)
  } catch (error) {
    reportFailure("bag_transfer_failed", error)
  }
  return seeOther(returnTo)
}

/** Whether the two states are one, compared in a time that doesn't depend on where they differ. */
function sameState(expected: string, given: string): boolean {
  const a = Buffer.from(expected)
  const b = Buffer.from(given)
  return a.length === b.length && timingSafeEqual(a, b)
}
