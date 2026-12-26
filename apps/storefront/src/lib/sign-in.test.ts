import { beforeEach, describe, expect, it, vi } from "vitest"

import { readAccount } from "@/lib/data/account"
import { readCart, readOrderedBagId } from "@/lib/data/bag"
import { clearCartId } from "@/lib/medusa/cookies"

import { connectGoogle, moveBagToCustomer } from "./sign-in"

// Moving the bag at sign-in, and Connect Google's check of the email, the store's own cases (ADR
// 0092, ADR 0098, ADR 0136). The cart's read, the account's read, the cookie and the SDK are
// stubbed.

const transferCart = vi.fn()
const callback = vi.fn()
const fetch = vi.fn()

vi.mock("server-only", () => ({}))
// The shopper's address, as the edge names it, goes to the backend's limit on tries.
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-ak-edge-ip": "203.0.113.7" }),
}))
vi.mock("@/lib/data/account", () => ({ readAccount: vi.fn() }))
vi.mock("@/lib/data/bag", () => ({ readCart: vi.fn(), readOrderedBagId: vi.fn() }))
vi.mock("@/lib/medusa/cookies", () => ({ clearCartId: vi.fn() }))
vi.mock("@/lib/medusa/sdk", () => ({
  medusa: () => ({ auth: { callback }, client: { fetch }, store: { cart: { transferCart } } }),
}))

const TOKEN = "header.claims.signature"
const BEARER = { authorization: `Bearer ${TOKEN}` }

/** A token as Medusa signs it, its claims readable; the signature is the backend's to check. */
const tokenOf = (claims: object) =>
  `header.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.signature`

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

  // The store's own (ADR 0203): the empty bag names that order to the shopper who is back.
  it("keeps a bag that is an order of the customer who signed in, and moves nothing", async () => {
    vi.mocked(readCart).mockResolvedValueOnce(null)
    vi.mocked(readOrderedBagId).mockResolvedValueOnce("cart_1")

    await moveBagToCustomer(TOKEN)

    expect(readOrderedBagId).toHaveBeenCalledWith(BEARER)
    expect(transferCart).not.toHaveBeenCalled()
    expect(clearCartId).not.toHaveBeenCalled()
  })
})

describe("connectGoogle", () => {
  const session = { token: "session-token", customerId: "cus_priya" }

  beforeEach(() => {
    vi.mocked(readAccount).mockResolvedValue({
      email: "Priya.Sen@example.com",
      first_name: "Priya",
      last_name: "Sen",
      name: "Priya Sen",
      phone: null,
      addresses: [],
    })
  })

  it("sends the Google sign-in's token to the store's route with the session, for the account's own email in any case", async () => {
    const google = tokenOf({ user_metadata: { email: " PRIYA.SEN@example.com" } })
    callback.mockResolvedValueOnce(google)

    expect(await connectGoogle("the-code", "the-state", session)).toBe("connected")
    expect(fetch).toHaveBeenCalledWith("/store/customers/me/google", {
      method: "POST",
      headers: { "x-ak-client-ip": "203.0.113.7", authorization: "Bearer session-token" },
      body: { token: google },
    })
  })

  it("throws, making no call, for a token that carries no email or one that isn't a token", async () => {
    callback.mockResolvedValueOnce(tokenOf({ user_metadata: {} }))
    await expect(connectGoogle("the-code", "the-state", session)).rejects.toThrow()

    callback.mockResolvedValueOnce("not-a-token")
    await expect(connectGoogle("the-code", "the-state", session)).rejects.toThrow()

    expect(fetch).not.toHaveBeenCalled()
  })

  it("throws when Medusa answers the code with no token, so the caller says the run failed", async () => {
    callback.mockResolvedValueOnce({ location: "https://accounts.google.com/" })

    await expect(connectGoogle("the-code", "the-state", session)).rejects.toThrow(
      "google_sign_in_answered_without_token"
    )
    expect(fetch).not.toHaveBeenCalled()
  })
})
