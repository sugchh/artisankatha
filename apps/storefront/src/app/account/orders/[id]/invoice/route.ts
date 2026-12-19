import { signInPath } from "@/lib/auth-return-path"
import { readAccountInvoice } from "@/lib/data/account"
import { readSession } from "@/lib/data/session"
import { invoiceDownload } from "@/lib/invoice-download"
import { seeOther } from "@/lib/see-other"

/**
 * GET /account/orders/[id]/invoice (ADR 0140): the order page's Download invoice. The browser never
 * asks Medusa: this handler reads the invoice's PDF on the server with the signed-in shopper's
 * token, which the backend serves for the account's own order with an issued invoice alone, and
 * streams it on (lib/invoice-download.ts), or comes back to the order's page. Without a session the
 * shopper goes to Sign in and comes back to the order. A refused session comes back to the order's
 * page, which asks for a sign-in again.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
): Promise<Response> {
  const [{ id }, session] = await Promise.all([params, readSession()])
  const orderPage = `/account/orders/${encodeURIComponent(id)}`
  if (!session) return seeOther(signInPath(orderPage))
  return invoiceDownload(() => readAccountInvoice(session, id), orderPage)
}
