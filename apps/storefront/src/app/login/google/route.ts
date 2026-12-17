import type { NextRequest } from "next/server"

import { safeReturnPath, signInRefusedPath } from "@/lib/auth-return-path"
import { writeGoogleSignIn } from "@/lib/medusa/cookies"
import { reportFailure } from "@/lib/report"
import { seeOther } from "@/lib/see-other"
import { startGoogleSignIn } from "@/lib/sign-in"

// GET /login/google (ADR 0134): where Continue with Google, a plain link, leads. It starts Medusa's
// Google sign-in on the server, keeps the state Medusa put in Google's address in a 20-minute
// cookie beside the path to return to, so the callback answers only in the browser that started
// it, and answers 303 to Google. A sign-in that can't start goes back to Sign in with its one line,
// and the failure is reported.
export async function GET(request: NextRequest): Promise<Response> {
  const returnTo = safeReturnPath(request.nextUrl.searchParams.get("next"))
  try {
    const google = await startGoogleSignIn()
    const state = google.searchParams.get("state")
    if (!state) throw new Error("google_sign_in_started_without_state")
    await writeGoogleSignIn({ state, returnTo })
    return seeOther(google.href)
  } catch (error) {
    reportFailure("google_sign_in_start_failed", error)
    return seeOther(signInRefusedPath(returnTo))
  }
}
