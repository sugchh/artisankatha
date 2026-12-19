import { beforeEach, describe, expect, it, vi } from "vitest"

import { readOrderViewByToken } from "@/lib/data/order"
import { clearOrderToken, writeOrderToken } from "@/lib/medusa/cookies"
import { orderView } from "@/lib/order.fixtures"
import { reportFailure } from "@/lib/report"

import { GET } from "./route"

// The emailed link's exchange (04 E.3): the token in the path is checked
// with the backend and moved into the order cookie, and the answer is a 303
// to the order page, so the token leaves the address bar, the history and
// the Referer at once. A token the backend refuses clears the cookie
// instead, so the page says where a fresh link is; a backend that cannot be
// read keeps the token for the page to try again.
//
// The old store's app/order/[token]/route.test.ts, whole (ADR 0145).

vi.mock("@/lib/data/order", () => ({ readOrderViewByToken: vi.fn() }))
vi.mock("@/lib/medusa/cookies", () => ({ clearOrderToken: vi.fn(), writeOrderToken: vi.fn() }))
vi.mock("@/lib/report", () => ({ reportFailure: vi.fn() }))

const read = vi.mocked(readOrderViewByToken)
const write = vi.mocked(writeOrderToken)
const clear = vi.mocked(clearOrderToken)

const get = (token: string) =>
  GET(new Request(`http://storefront.localhost:8080/order/${token}`), {
    params: Promise.resolve({ token }),
  })

beforeEach(() => {
  vi.clearAllMocks()
})

describe("GET /order/[token]", () => {
  it("moves a token the backend accepts into the order cookie and answers 303 to the order page, never stored", async () => {
    read.mockResolvedValue(orderView())
    const response = await get("body.sig")
    expect(read).toHaveBeenCalledWith("body.sig")
    expect(write).toHaveBeenCalledWith("body.sig")
    expect(clear).not.toHaveBeenCalled()
    expect(response.status).toBe(303)
    expect(response.headers.get("location")).toBe("/order/view")
    expect(response.headers.get("cache-control")).toBe("no-store")
  })

  it("clears the order cookie for a token the backend refuses, and still answers 303 to the order page", async () => {
    read.mockResolvedValue(null)
    const response = await get("forged")
    expect(clear).toHaveBeenCalledTimes(1)
    expect(write).not.toHaveBeenCalled()
    expect(response.status).toBe(303)
    expect(response.headers.get("location")).toBe("/order/view")
  })

  it("keeps the token for the page to try again when the backend cannot be read, and reports the failure", async () => {
    const failure = new Error("backend down")
    read.mockRejectedValue(failure)
    const response = await get("body.sig")
    expect(reportFailure).toHaveBeenCalledWith("order_link_exchange_failed", failure)
    expect(write).toHaveBeenCalledWith("body.sig")
    expect(response.status).toBe(303)
  })
})
