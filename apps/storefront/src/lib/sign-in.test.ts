import { beforeEach, describe, expect, it, vi } from "vitest"

import { readCart } from "@/lib/data/bag"
import { clearCartId } from "@/lib/medusa/cookies"

import { moveBagToCustomer } from "./sign-in"

// Moving the bag at sign-in, the store's own cases (ADR 0092, ADR 0098). The cart's read, the
// cookie and the SDK are stubbed.

const transferCart = vi.fn()

vi.mock("server-only", () => ({}))
vi.mock("@/lib/data/bag", () => ({ readCart: vi.fn() }))
vi.mock("@/lib/medusa/cookies", () => ({ clearCartId: vi.fn() }))
vi.mock("@/lib/medusa/sdk", () => ({ medusa: () => ({ store: { cart: { transferCart } } }) }))

const TOKEN = "header.claims.signature"
const BEARER = { authorization: `Bearer ${TOKEN}` }

beforeEach(() => {
  vi.clearAllMocks()
})

describe("moveBagToCustomer", () => {
  it("reads the bag with the new token, and moves the bag Medusa answers to the customer who signed in", async () => {
    const bag = { id: "cart_1" } as Awaited<ReturnType<typeof readCart>>
    vi.mocked(readCart).mockResolvedValueOnce(bag)

    await moveBagToCustomer(TOKEN)

    expect(readCart).toHaveBeenCalledWith([], BEARER)
    expect(transferCart).toHaveBeenCalledWith("cart_1", { fields: "id" }, BEARER)
    expect(clearCartId).not.toHaveBeenCalled()
  })

  it("forgets a bag that reads as none: another customer's, one Medusa no longer has, or no bag", async () => {
    vi.mocked(readCart).mockResolvedValueOnce(null)

    await moveBagToCustomer(TOKEN)

    expect(transferCart).not.toHaveBeenCalled()
    expect(clearCartId).toHaveBeenCalled()
  })
})
