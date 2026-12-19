import { beforeEach, describe, expect, it, vi } from "vitest"

import { readOrderInvoice } from "@/lib/data/order"
import { readOrderToken } from "@/lib/medusa/cookies"
import { reportFailure } from "@/lib/report"

import { GET } from "./route"

// The invoice download (04 E.4.9): the PDF the backend serves behind the
// order cookie's token, streamed on with its type and file name and never
// stored; without the cookie, or for an order the backend has no invoice
// for, a 303 to the order page, which says where things stand.
//
// The old store's app/order/view/invoice/route.test.ts (ADR 0145). Its one change: the answer is
// `private, no-store`, as the account's invoice route's is (ADR 0140), where the old was
// `no-store`. The case for a backend that fails, which comes back to the page saying so, is the
// store's, as on the account's route.

vi.mock("@/lib/data/order", () => ({ readOrderInvoice: vi.fn() }))
vi.mock("@/lib/medusa/cookies", () => ({ readOrderToken: vi.fn() }))
vi.mock("@/lib/report", () => ({ reportFailure: vi.fn() }))

const read = vi.mocked(readOrderInvoice)
const token = vi.mocked(readOrderToken)

beforeEach(() => {
  vi.clearAllMocks()
  token.mockResolvedValue("body.sig")
})

describe("GET /order/view/invoice", () => {
  it("streams the invoice's PDF on with its type and file name, never stored", async () => {
    read.mockResolvedValue(
      new Response("%PDF-1.7 invoice", {
        headers: {
          "content-type": "application/pdf",
          "content-disposition": 'attachment; filename="AK-26-27-000123.pdf"',
        },
      })
    )
    const response = await GET()
    expect(read).toHaveBeenCalledWith("body.sig")
    expect(response.status).toBe(200)
    expect(response.headers.get("content-type")).toBe("application/pdf")
    expect(response.headers.get("content-disposition")).toBe(
      'attachment; filename="AK-26-27-000123.pdf"'
    )
    expect(response.headers.get("cache-control")).toBe("private, no-store")
    expect(await response.text()).toBe("%PDF-1.7 invoice")
  })

  it("sends a shopper without the order cookie to the order page, with no backend read", async () => {
    token.mockResolvedValue(undefined)
    const response = await GET()
    expect(read).not.toHaveBeenCalled()
    expect(response.status).toBe(303)
    expect(response.headers.get("location")).toBe("/order/view")
  })

  it("sends a shopper whose order has no invoice yet, or whose token the backend refuses, to the order page", async () => {
    read.mockResolvedValue(null)
    const response = await GET()
    expect(response.status).toBe(303)
    expect(response.headers.get("location")).toBe("/order/view")
  })

  it("reports a backend that fails or doesn't answer in time, and sends the shopper to the order page saying so", async () => {
    const failure = new DOMException("The operation timed out.", "TimeoutError")
    read.mockRejectedValue(failure)
    const response = await GET()
    expect(response.status).toBe(303)
    expect(response.headers.get("location")).toBe("/order/view?invoice=failed")
    expect(reportFailure).toHaveBeenCalledWith("invoice_read_failed", failure)
  })
})
