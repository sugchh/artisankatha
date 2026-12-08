import { beforeEach, describe, expect, it, vi } from "vitest"

import { readCart } from "@/lib/data/bag"
import { clearCartId } from "@/lib/medusa/cookies"

import { moveBagToCustomer } from "./sign-in"

// Moving the bag at sign-in, the store's own cases (ADR 0092). Medusa moves any cart it is asked
// to, so the store moves only a bag that is nobody's, or the shopper's already. Another customer's
// bag, left in a shared browser, keeps its owner and its address, and this browser forgets it. The
// cart's read, the cookie and the SDK are stubbed.

const transferCart = vi.fn()

vi.mock("server-only", () => ({}))
vi.mock("@/lib/data/bag", () => ({ readCart: vi.fn() }))
vi.mock("@/lib/medusa/cookies", () => ({ clearCartId: vi.fn() }))
vi.mock("@/lib/medusa/sdk", () => ({ medusa: () => ({ store: { cart: { transferCart } } }) }))

/** A token as Medusa signs it for a customer, read here as the store reads it: unchecked. */
const tokenFor = (customerId: string) => {
  const claims = { actor_type: "customer", actor_id: customerId, exp: 9_999_999_999 }
  return ["e30", Buffer.from(JSON.stringify(claims)).toString("base64url"), "signature"].join(".")
}

const cartOf = (owner: string | null) =>
  ({ id: "cart_1", customer_id: owner }) as Awaited<ReturnType<typeof readCart>>

beforeEach(() => {
  vi.clearAllMocks()
})

describe("moveBagToCustomer", () => {
  it("moves a bag that is nobody's, or already the shopper's, to the customer who signed in", async () => {
    const token = tokenFor("cus_asha")
    for (const owner of [null, "cus_asha"]) {
      vi.mocked(readCart).mockResolvedValueOnce(cartOf(owner))
      await moveBagToCustomer(token)
    }

    expect(readCart).toHaveBeenCalledWith(["customer.id"])
    expect(transferCart).toHaveBeenCalledTimes(2)
    expect(transferCart).toHaveBeenCalledWith(
      "cart_1",
      { fields: "id" },
      { authorization: `Bearer ${token}` }
    )
    expect(clearCartId).not.toHaveBeenCalled()
  })

  it("leaves another customer's bag with its owner and its address, and forgets it here", async () => {
    vi.mocked(readCart).mockResolvedValueOnce(cartOf("cus_meera"))

    await moveBagToCustomer(tokenFor("cus_asha"))

    expect(transferCart).not.toHaveBeenCalled()
    expect(clearCartId).toHaveBeenCalled()
  })

  it("moves nothing without an open bag", async () => {
    vi.mocked(readCart).mockResolvedValueOnce(null)

    await moveBagToCustomer(tokenFor("cus_asha"))

    expect(transferCart).not.toHaveBeenCalled()
    expect(clearCartId).not.toHaveBeenCalled()
  })
})
