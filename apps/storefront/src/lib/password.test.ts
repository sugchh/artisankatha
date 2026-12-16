// @ts-expect-error slice 55: the shared package has no security check yet
import { CLIENT_IP_HEADER, TURNSTILE_TOKEN_HEADER } from "@artisankatha/shared"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { medusa } from "@/lib/medusa/sdk"

import {
  requestPasswordReset,
  resetClaimsOf,
  saveNewPassword,
  signInWithPassword,
} from "./password"

// Password sign-in and reset with Medusa, on the server (04 E.4.10, D.7,
// TMA.3; ADR-226): each call through the server-only SDK, the sign-in and
// the reset request carrying the shopper's address for the rate limits. A
// token that names no customer yet, a confirmed code's whose account was
// never made, makes the account first, then the one refresh.
//
// The old file comes whole (ADR 0131), with the store's client, medusa(), where the old one was
// medusaSdk(). Its case of Forgot's call with the security check waits for slice 55; the store's
// own case asks for the link without it.

vi.mock("server-only", () => ({}))
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-ak-edge-ip": "203.0.113.7" }),
}))
vi.mock("@/lib/medusa/sdk", () => ({ medusa: vi.fn() }))

const sdk = {
  client: { fetch: vi.fn() },
  store: { customer: { create: vi.fn() } },
  auth: { refresh: vi.fn() },
}

/** A token with these claims, as Medusa signs one; its signature is the backend's to check. */
const tokenOf = (claims: object) =>
  `header.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.signature`

const NAMED = tokenOf({ actor_type: "customer", actor_id: "cus_01", exp: 4_102_444_800 })
const UNNAMED = tokenOf({ actor_type: "customer", actor_id: "", exp: 4_102_444_800 })

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(medusa).mockReturnValue(sdk as never)
})

describe("signInWithPassword", () => {
  it("signs in through the store's handler with the shopper's address, and keeps a token that names the customer", async () => {
    sdk.client.fetch.mockResolvedValueOnce({ token: NAMED })

    expect(await signInWithPassword("asha@example.com", "quiet lantern")).toBe(NAMED)
    expect(sdk.client.fetch).toHaveBeenCalledWith("/auth/customer/emailpass", {
      method: "POST",
      body: { email: "asha@example.com", password: "quiet lantern" },
      headers: { [CLIENT_IP_HEADER]: "203.0.113.7" },
    })
    expect(sdk.store.customer.create).not.toHaveBeenCalled()
  })

  it("makes the account for a confirmed identity that has none, then trades the token once", async () => {
    sdk.client.fetch.mockResolvedValueOnce({ token: UNNAMED })
    sdk.store.customer.create.mockResolvedValueOnce({ customer: { id: "cus_02" } })
    sdk.auth.refresh.mockResolvedValueOnce({ token: NAMED })

    expect(await signInWithPassword("asha@example.com", "quiet lantern")).toBe(NAMED)
    expect(sdk.store.customer.create).toHaveBeenCalledWith(
      {},
      {},
      { authorization: `Bearer ${UNNAMED}` }
    )
    expect(sdk.auth.refresh).toHaveBeenCalledTimes(1)
  })

  it("answers nothing for an identity whose code was never confirmed", async () => {
    sdk.client.fetch.mockResolvedValueOnce({ verification_required: true, token: UNNAMED })

    expect(await signInWithPassword("asha@example.com", "quiet lantern")).toBeNull()
    expect(sdk.store.customer.create).not.toHaveBeenCalled()
  })
})

describe("requestPasswordReset", () => {
  it.skip("slice 55: asks Medusa's reset for the email, with the security check and the shopper's address", async () => {
    // @ts-expect-error slice 55: Forgot sends no security check yet
    await requestPasswordReset({ email: "asha@example.com", turnstileToken: "turnstile-token" })

    expect(sdk.client.fetch).toHaveBeenCalledWith("/auth/customer/emailpass/reset-password", {
      method: "POST",
      body: { identifier: "asha@example.com" },
      headers: {
        accept: "text/plain",
        [CLIENT_IP_HEADER]: "203.0.113.7",
        [TURNSTILE_TOKEN_HEADER]: "turnstile-token",
      },
    })
  })
})

describe("saveNewPassword", () => {
  it("saves the password under the link's token, with the shopper's address", async () => {
    await saveNewPassword("reset-token", "brass kettle")

    expect(sdk.client.fetch).toHaveBeenCalledWith("/auth/customer/emailpass/update", {
      method: "POST",
      body: { password: "brass kettle" },
      headers: { [CLIENT_IP_HEADER]: "203.0.113.7", authorization: "Bearer reset-token" },
    })
  })
})

describe("resetClaimsOf", () => {
  const link = (claims: object) => tokenOf({ purpose: "reset", actor_type: "customer", ...claims })

  it("reads the email of a live password link", () => {
    expect(resetClaimsOf(link({ entity_id: "asha@example.com", exp: 2_000 }), 1_999)).toEqual({
      email: "asha@example.com",
    })
  })

  it("reads nothing for a link past its 15 minutes, a session token or no token at all", () => {
    expect(resetClaimsOf(link({ entity_id: "asha@example.com", exp: 2_000 }), 2_000)).toBeNull()
    expect(resetClaimsOf(NAMED, 0)).toBeNull()
    expect(resetClaimsOf("not-a-token", 0)).toBeNull()
  })
})

// The store's own case, while the security check waits: Forgot's call with the shopper's address.
describe("requestPasswordReset, the store's own", () => {
  it("asks the store's Forgot route for the email, with the shopper's address", async () => {
    await requestPasswordReset({ email: "asha@example.com" })

    expect(sdk.client.fetch).toHaveBeenCalledWith("/auth/customer/emailpass/reset-password", {
      method: "POST",
      body: { identifier: "asha@example.com" },
      headers: { accept: "text/plain", [CLIENT_IP_HEADER]: "203.0.113.7" },
    })
  })
})
