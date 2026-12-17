import { timingSafeEqual } from "node:crypto"

import type { NextRequest } from "next/server"

import { safeReturnPath, signInRefusedPath } from "@/lib/auth-return-path"
import { googleRefusedPath } from "@/lib/google-sign-in"
import { readSession } from "@/lib/data/session"
import { DETAILS_PATH, googleAnswerPath } from "@/lib/details-form"
import { takeGoogleSignIn, writeSessionToken } from "@/lib/medusa/cookies"
import { isUnauthorized, refusalCode } from "@/lib/medusa/request"
import { reportFailure } from "@/lib/report"
import { seeOther } from "@/lib/see-other"
import { connectGoogle, finishGoogleSignIn, moveBagToCustomer } from "@/lib/sign-in"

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
//
// A connect run, Your details' Connect Google (ADR 0136), its intent read from the same cookie in
// the same one read, never writes the session or moves the bag. With the session still held,
// Google's email is compared with the account's before the store's route is asked to join them,
// and the shopper comes back to Your details: Google joined when the two are the same, or the key
// of its line (`?google=other_email`) when they aren't. No email travels in a path or a report. A
// connect run with no session left exchanges nothing and lands on Your details, which asks to sign
// in, and one that doesn't finish goes back there with its own line.
export async function GET(request: NextRequest): Promise<Response> {
  const query = request.nextUrl.searchParams
  const started = await takeGoogleSignIn()
  const state = query.get("state")
  const code = query.get("code")
  const returnTo = safeReturnPath(started?.returnTo)
  if (!started || !state || !code || !sameState(started.state, state)) {
    return seeOther(googleRefusedPath({ intent: started?.intent ?? "sign-in", returnTo }))
  }
  if (started.intent === "connect") return finishConnect(code, state)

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

/** A connect run's end, with the session held: Your details, Google joined or its line's key. */
async function finishConnect(code: string, state: string): Promise<Response> {
  const session = await readSession()
  if (!session) return seeOther(DETAILS_PATH)
  try {
    return seeOther(googleAnswerPath(await connectGoogle(code, state, session)))
  } catch (error) {
    if (!isUnauthorized(error)) reportFailure("google_connect_failed", error)
    return seeOther(googleAnswerPath("failed"))
  }
}

/** Whether the two states are one, compared in a time that doesn't depend on where they differ. */
function sameState(expected: string, given: string): boolean {
  const a = Buffer.from(expected)
  const b = Buffer.from(given)
  return a.length === b.length && timingSafeEqual(a, b)
}
