import { readOrderViewByToken } from "@/lib/data/order"
import { clearOrderToken, writeOrderToken } from "@/lib/medusa/cookies"
import { ORDER_LINK_PAGE } from "@/lib/order"
import { reportFailure } from "@/lib/report"
import { seeOther } from "@/lib/see-other"

// GET /order/[token] (ADR 0145): the link in every order email. The backend checks the token in the
// path, which alone opens the order, and the token moves into the httpOnly order cookie; the
// answer is a 303 to the order link's page, never stored, so the token leaves the address bar and
// is never a page's referrer, and the page reads the order from the cookie. A token the backend
// refuses (forged, expired, another order's) drops the cookie instead, so the page says where to
// find the order rather than show an older one. A backend that can't be asked is no verdict on the
// token: the cookie keeps it for the page to ask again, and the failure is logged under its label.
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ token: string }> }
): Promise<Response> {
  const { token } = await params
  try {
    const order = await readOrderViewByToken(token)
    await (order ? writeOrderToken(token) : clearOrderToken())
  } catch (error) {
    reportFailure("order_link_exchange_failed", error)
    await writeOrderToken(token)
  }
  return seeOther(ORDER_LINK_PAGE)
}
