import { FetchError } from "@medusajs/js-sdk"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { readAttempt } from "@/lib/data/attempt"
import { attemptAnswer as attempt } from "@/lib/order.fixtures"

import { generateMetadata } from "./page"

// The payment-confirming page's browser tab (05 §8.10, ADR-340): titled as
// its h1 says where the payment stands, read from the cart's own attempt
// with the reader and the cookie stubbed: the order placed meanwhile, the
// refund being made, the refund made and the payment never received each
// by their heading, and the payment being confirmed, an attempt that is not
// this cart's and an attempt that cannot be read as the payment being
// confirmed. Every outcome stays out of search indexes.
//
// The old store's page.test.ts. Its changes: the attempt is read with the shopper's session, which
// the reader takes itself (ADR 0098), so no cart cookie is stubbed, and the read answers none
// without a session (lib/data/attempt.test.ts) where the old case had no cart; a converted
// attempt's order is its id alone (ADR 0138); an attempt given up is headed "This payment didn't
// complete"; and an attempt that isn't the shopper's, or none, has a heading of its own, which
// titles the tab.

vi.mock("server-only", () => ({}))
vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }))
vi.mock("@/lib/data/attempt", () => ({ readAttempt: vi.fn() }))
vi.mock("@/lib/data/bag", () => ({ readBagOrNone: vi.fn() }))
vi.mock("@/lib/data/bag-lines", () => ({ readPiecesByHandle: vi.fn(), handlesOf: vi.fn() }))
vi.mock("@/lib/data/delivery", () => ({ readDelivery: vi.fn() }))
vi.mock("@/lib/data/session", () => ({ readSession: vi.fn() }))

const metadataFor = (params: Record<string, string>) =>
  generateMetadata({ searchParams: Promise.resolve(params) })

const unindexed = { index: false, follow: false }

beforeEach(() => {
  vi.mocked(readAttempt).mockReset()
})

describe("the payment-confirming page's metadata", () => {
  it("is titled as being confirmed while the cart's own payment is", async () => {
    vi.mocked(readAttempt).mockResolvedValue(attempt())
    expect(await metadataFor({ attempt: "pa_1" })).toEqual({
      title: "Confirming your payment",
      robots: unindexed,
    })
    expect(readAttempt).toHaveBeenCalledWith("pa_1")
  })

  it("is titled by the placed heading once the attempt has converted meanwhile", async () => {
    vi.mocked(readAttempt).mockResolvedValue(
      attempt({ status: "converted", order: { id: "order_1" } })
    )
    expect(await metadataFor({ attempt: "pa_1" })).toEqual({
      title: "Your payment is through",
      robots: unindexed,
    })
  })

  it("is titled by each ended outcome's heading", async () => {
    const titles = [
      [{ status: "refund_pending" }, "We're refunding this payment"],
      [{ status: "refund_failed" }, "We're refunding this payment"],
      [{ status: "refunded" }, "We've refunded this payment"],
      [{ status: "expired", end_reason: "abandoned" }, "This payment didn't complete"],
    ] as const
    for (const [over, title] of titles) {
      vi.mocked(readAttempt).mockResolvedValue(attempt(over))
      expect(await metadataFor({ attempt: "pa_1" })).toEqual({ title, robots: unindexed })
    }
  })

  it("says nothing of an attempt that is not this cart's, or without a cart or an attempt", async () => {
    vi.mocked(readAttempt).mockResolvedValue(null)
    expect(await metadataFor({ attempt: "pa_2" })).toEqual({
      title: "This payment isn't in this account",
      robots: unindexed,
    })
    vi.mocked(readAttempt).mockClear()
    expect((await metadataFor({})).title).toBe("This payment isn't in this account")
    expect(readAttempt).not.toHaveBeenCalled()
  })

  it("is titled as being confirmed when the attempt cannot be read, leaving the failure to the page", async () => {
    vi.mocked(readAttempt).mockRejectedValue(
      new FetchError("Service Unavailable", "Service Unavailable", 503)
    )
    expect(await metadataFor({ attempt: "pa_1" })).toEqual({
      title: "Confirming your payment",
      robots: unindexed,
    })
  })
})
