import { beforeEach, describe, expect, it, vi } from "vitest"

import { readAccountInvoice } from "@/lib/data/account"
import { readSession } from "@/lib/data/session"
import { reportFailure } from "@/lib/report"

import { GET } from "./route"

// The invoice download (ADR 0140): the PDF the backend serves for the account's own order, streamed
// on with its type and file name and never stored; without a session, Sign in, coming back to the
// order; for an order the backend has no invoice for, a 303 to the order's page, which says where
// things stand.
//
// The old store's app/order/view/invoice/route.test.ts, brought to the account's route the old
// store also had; the order link's route has its own copy (ADR 0145). Its changes: the read is the
// account's, with the session, where the old read behind the order cookie's token; without a
// session the shopper goes to Sign in and comes back to the order, where the old went to the order
// link's page; an order with no invoice, or a refusal, goes to the account's order page; and the
// answer is `private, no-store` (ADR 0140), where the old was `no-store`. The case for a backend
// that fails, which comes back to the order's page saying so, is the store's. The read's own cases
// are in lib/data/account.test.ts.

vi.mock("@/lib/data/account", () => ({ readAccountInvoice: vi.fn() }))
vi.mock("@/lib/report", () => ({ reportFailure: vi.fn() }))
vi.mock("@/lib/data/session", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/data/session")>()),
  readSession: vi.fn(),
}))

const ORDER = "order_01KCQ8ZK4Y3M2N6P7R9S0T1V2W"
const ORDER_PAGE = `/account/orders/${ORDER}`
const SESSION = { token: "customer-token", customerId: "cus_01" }

const read = vi.mocked(readAccountInvoice)
const session = vi.mocked(readSession)

const get = (id = ORDER) =>
  GET(new Request(`http://storefront.localhost:8080/account/orders/${id}/invoice`), {
    params: Promise.resolve({ id }),
  })

beforeEach(() => {
  vi.clearAllMocks()
  session.mockResolvedValue(SESSION)
})

describe("GET /account/orders/[id]/invoice", () => {
  it("streams the invoice's PDF on with its type and file name, never stored", async () => {
    read.mockResolvedValue(
      new Response("%PDF-1.7 invoice", {
        headers: {
          "content-type": "application/pdf",
          "content-disposition": 'attachment; filename="AK-26-27-000123.pdf"',
        },
      })
    )
    const response = await get()
    expect(read).toHaveBeenCalledWith(SESSION, ORDER)
    expect(response.status).toBe(200)
    expect(response.headers.get("content-type")).toBe("application/pdf")
    expect(response.headers.get("content-disposition")).toBe(
      'attachment; filename="AK-26-27-000123.pdf"'
    )
    expect(response.headers.get("cache-control")).toBe("private, no-store")
    expect(await response.text()).toBe("%PDF-1.7 invoice")
  })

  it("sends a shopper without a session to Sign in, coming back to the order, with no backend read", async () => {
    session.mockResolvedValue(null)
    const response = await get()
    expect(read).not.toHaveBeenCalled()
    expect(response.status).toBe(303)
    expect(response.headers.get("location")).toBe(`/login?next=${encodeURIComponent(ORDER_PAGE)}`)
  })

  it("sends a shopper whose order has no invoice yet, or whose session the backend refuses, to the order page", async () => {
    read.mockResolvedValue(null)
    const response = await get()
    expect(response.status).toBe(303)
    // Quietly: the card already says where the invoice stands.
    expect(response.headers.get("location")).toBe(ORDER_PAGE)
    expect(reportFailure).not.toHaveBeenCalled()
  })

  it("reports a backend that fails or doesn't answer in time, and sends the shopper to the order page saying so", async () => {
    const failure = new DOMException("The operation timed out.", "TimeoutError")
    read.mockRejectedValue(failure)
    const response = await get()
    expect(response.status).toBe(303)
    expect(response.headers.get("location")).toBe(`${ORDER_PAGE}?invoice=failed`)
    expect(reportFailure).toHaveBeenCalledWith("invoice_read_failed", failure)
  })

  it("comes back to the order's own page, its id escaped, whatever the id", async () => {
    read.mockResolvedValue(null)
    const response = await get("../../admin")
    expect(response.headers.get("location")).toBe("/account/orders/..%2F..%2Fadmin")
  })
})
