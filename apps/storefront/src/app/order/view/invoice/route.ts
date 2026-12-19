import { readOrderInvoice } from "@/lib/data/order"
import { invoiceDownload } from "@/lib/invoice-download"
import { readOrderToken } from "@/lib/medusa/cookies"
import { ORDER_LINK_PAGE } from "@/lib/order"
import { seeOther } from "@/lib/see-other"

/**
 * GET /order/view/invoice (ADR 0145): Download invoice on the order link's page. The browser never
 * asks Medusa: the handler reads the invoice with the order cookie's token, which the backend
 * serves for that token's order alone, and answers as the account's invoice route does. Without
 * the cookie the shopper goes to the order link's page, which says where to find the order.
 */
export async function GET(): Promise<Response> {
  const token = await readOrderToken()
  if (!token) return seeOther(ORDER_LINK_PAGE)
  return invoiceDownload(() => readOrderInvoice(token), ORDER_LINK_PAGE)
}
