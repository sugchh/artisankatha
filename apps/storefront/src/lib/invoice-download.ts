import { invoiceFailedPath } from "@/lib/order"
import { reportFailure } from "@/lib/report"
import { seeOther } from "@/lib/see-other"

/**
 * A Download invoice route's answer (ADR 0140), once its route knows whose invoice to read: the
 * PDF `read` gets from the backend, streamed on under the backend's file name, drawn for each
 * request and kept by no cache. Whatever the backend refuses (an order with no invoice yet, a
 * session or a token it no longer takes) goes quietly back to the order's `page`, which says where
 * things stand. A backend that fails is logged under a fixed label, and the page comes with
 * `invoice=failed`, so its Invoice card says the download failed.
 */
export async function invoiceDownload(
  read: () => Promise<Response | null>,
  page: string
): Promise<Response> {
  try {
    const invoice = await read()
    return invoice ? pdfAnswer(invoice) : seeOther(page)
  } catch (error) {
    reportFailure("invoice_read_failed", error)
    return seeOther(invoiceFailedPath(page))
  }
}

/** The PDF as it came, under the backend's file name, for this shopper's browser alone. */
function pdfAnswer(invoice: Response): Response {
  return new Response(invoice.body, {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": invoice.headers.get("content-disposition") ?? "attachment",
      "cache-control": "private, no-store",
    },
  })
}
