import { signInPath } from "@/lib/auth-return-path"
import { readAccountInvoice } from "@/lib/data/account"
import { readSession } from "@/lib/data/session"
import { invoiceFailedPath } from "@/lib/order"
import { reportFailure } from "@/lib/report"
import { seeOther } from "@/lib/see-other"

/**
 * GET /account/orders/[id]/invoice (ADR 0140): the order page's Download invoice. The browser never
 * asks Medusa: this handler reads the invoice's PDF on the server with the signed-in shopper's
 * token, which the backend serves for the account's own order with an issued invoice alone, and
 * streams it on with its type and file name, drawn for each request and kept by no cache. Without a
 * session the shopper goes to Sign in and comes back to the order. Whatever the backend refuses (an
 * order with no invoice yet, another account's, a session Medusa no longer takes) goes quietly to
 * the order's page, which says where things stand, or asks for a sign-in again. A backend that
 * fails is logged under a fixed label, and the order's page comes with `invoice=failed`, so its
 * Invoice card says the download failed.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
): Promise<Response> {
  const [{ id }, session] = await Promise.all([params, readSession()])
  const orderPage = `/account/orders/${encodeURIComponent(id)}`
  if (!session) return seeOther(signInPath(orderPage))
  try {
    const invoice = await readAccountInvoice(session, id)
    return invoice ? pdfAnswer(invoice) : seeOther(orderPage)
  } catch (error) {
    reportFailure("invoice_read_failed", error)
    return seeOther(invoiceFailedPath(orderPage))
  }
}

/** The PDF as it comes, under the backend's file name, for this shopper's browser alone. */
function pdfAnswer(invoice: Response): Response {
  return new Response(invoice.body, {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": invoice.headers.get("content-disposition") ?? "attachment",
      "cache-control": "private, no-store",
    },
  })
}
