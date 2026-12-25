import { isEmail } from "@artisankatha/shared"

import { clearResetToken, writeResetToken } from "@/lib/medusa/cookies"
import { resetClaimsOf } from "@/lib/password"
import { RESET_PATH } from "@/lib/password-form"
import { seeOther } from "@/lib/see-other"

// GET /reset-password/[token] (ADR 0131): the link in the password email. The token in the path
// moves into the short-lived httpOnly reset cookie, and the answer is a 303 to the page, so the
// token leaves the address bar, the history and the referrer at once. Nothing asks the backend
// here: the page asks what became of the link each time it is drawn, since a link opened on a phone
// can be saved on a laptop (ADR 0196). Only what reads as a live link for an email is kept, so a
// made-up link can't put words of its own on the page. Anything else lands on the expired link's
// page, and takes the link opened before with it: the page is about the link opened last.
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ token: string }> }
): Promise<Response> {
  const { token } = await params
  const link = resetClaimsOf(token, Date.now() / 1000)
  await (link && isEmail(link.email) ? writeResetToken(token) : clearResetToken())
  return seeOther(RESET_PATH)
}
