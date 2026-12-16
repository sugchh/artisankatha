import { isEmail } from "@artisankatha/shared"

import { writeResetToken } from "@/lib/medusa/cookies"
import { resetClaimsOf } from "@/lib/password"
import { RESET_PATH } from "@/lib/password-form"
import { seeOther } from "@/lib/see-other"

// GET /reset-password/[token] (ADR 0131): the link in the password email. The token in the path
// moves into the short-lived httpOnly reset cookie, and the answer is a 303 to the page, so the
// token leaves the address bar, the history and the referrer at once. Nothing asks the backend
// here: Medusa's token works once, so only saving the password spends it, and the page tells a link
// past its 15 minutes by the token's own expiry. Only what reads as a live link for an email is
// kept, so a made-up link can't put words of its own on the page; anything else lands on the
// expired link's page.
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ token: string }> }
): Promise<Response> {
  const { token } = await params
  const link = resetClaimsOf(token, Date.now() / 1000)
  if (link && isEmail(link.email)) await writeResetToken(token)
  return seeOther(RESET_PATH)
}
