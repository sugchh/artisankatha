import type Medusa from "@medusajs/js-sdk"
import { FetchError } from "@medusajs/js-sdk"
import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { customerMessage } from "@artisankatha/shared"

import { readAccount, type Account } from "@/lib/data/account"
import { readSession } from "@/lib/data/session"
import { takeGoogleSignIn, writeSessionToken } from "@/lib/medusa/cookies"
import { medusa } from "@/lib/medusa/sdk"
import { reportFailure } from "@/lib/report"
import { finishGoogleSignIn, moveBagToCustomer } from "@/lib/sign-in"

import { GET } from "./route"

// Google's return (04 F.7): the state must be the one this browser's cookie
// kept, or nothing is exchanged; a good one signs the shopper in for 30
// days, moves the bag and returns to where the sign-in started. A connect
// run from Your details (ADR-325) runs the real check against Medusa's
// answers: Google's verified email joins the account signed in only when it
// is the account's own, the session is never written, and either way the
// shopper comes back to Your details with no address in the path.
//
// The old file comes whole (ADR 0134). Its five cases of a connect run came with Your details
// (lesson 121, ADR 0136). Two change with the call: the store's own route joins Google, posted with
// the session and the Google sign-in's token (`client.fetch`), where the old store made the account
// with the Google token, and the SDK is lib/medusa/sdk's medusa(). The store's own cases send the
// Admin's email, and a password account's email that Google can't join, back to Sign in in their
// own words.

// The route reads Medusa's refusals through the request wrapper, which is server-only.
vi.mock("server-only", () => ({}))
// The shopper's address, as the edge names it, goes to the backend's limit on tries.
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-ak-edge-ip": "203.0.113.7" }),
}))
vi.mock("@/lib/medusa/cookies", () => ({ takeGoogleSignIn: vi.fn(), writeSessionToken: vi.fn() }))
vi.mock("@/lib/report", () => ({ reportFailure: vi.fn() }))
vi.mock("@/lib/medusa/sdk", () => ({ medusa: vi.fn() }))
vi.mock("@/lib/data/account", () => ({ readAccount: vi.fn() }))
vi.mock("@/lib/data/session", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/data/session")>()),
  readSession: vi.fn(),
}))
vi.mock("@/lib/sign-in", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/sign-in")>()),
  finishGoogleSignIn: vi.fn(),
  moveBagToCustomer: vi.fn(),
}))

const taken = vi.mocked(takeGoogleSignIn)
const finish = vi.mocked(finishGoogleSignIn)
const STATE = "a".repeat(64)

const get = (query: string) =>
  GET(new NextRequest(`http://storefront.localhost:8080/login/google/callback?${query}`))

/** A token as Medusa signs it, its claims readable; the signature is the backend's to check. */
const tokenOf = (claims: object) =>
  `header.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.signature`

/** The token Medusa's Google callback answers for a Google account it has not joined to any customer yet. */
const googleToken = (email: string) =>
  tokenOf({
    actor_id: "",
    actor_type: "customer",
    auth_identity_id: "authid_google",
    auth_provider: "google",
    user_metadata: { email, given_name: "Priya" },
  })

const SESSION = { token: "session-token", customerId: "cus_priya" }

const priya: Account = {
  email: "priya.sen@example.com",
  first_name: "Priya",
  last_name: "Sen",
  name: "Priya Sen",
  phone: null,
  addresses: [],
}

const sdk = {
  auth: { callback: vi.fn(), refresh: vi.fn() },
  client: { fetch: vi.fn() },
  store: { customer: { create: vi.fn() } },
}

beforeEach(() => {
  vi.clearAllMocks()
  taken.mockResolvedValue({ state: STATE, returnTo: "/checkout", intent: "sign-in" })
  finish.mockResolvedValue("customer-token")
  vi.mocked(medusa).mockReturnValue(sdk as unknown as Medusa)
  vi.mocked(readSession).mockResolvedValue(SESSION)
  vi.mocked(readAccount).mockResolvedValue(priya)
  sdk.store.customer.create.mockResolvedValue({ customer: { id: "cus_priya" } })
  sdk.auth.refresh.mockResolvedValue({ token: "named-token" })
  sdk.client.fetch.mockResolvedValue({ sign_in_methods: { google: true, password: true } })
})

describe("GET /login/google/callback", () => {
  it("signs the shopper in, moves the bag and answers 303 to where the sign-in started", async () => {
    const response = await get(`code=the-code&state=${STATE}`)

    expect(finish).toHaveBeenCalledWith("the-code", STATE)
    expect(writeSessionToken).toHaveBeenCalledWith("customer-token")
    expect(moveBagToCustomer).toHaveBeenCalledWith("customer-token")
    expect(response.status).toBe(303)
    expect(response.headers.get("location")).toBe("/checkout")
    expect(response.headers.get("cache-control")).toBe("no-store")
  })

  it.each([
    ["a forged state", `code=the-code&state=${"b".repeat(64)}`],
    ["a state of another length", "code=the-code&state=short"],
    ["no code", `state=${STATE}`],
    ["Google's refusal", `error=access_denied&state=${STATE}`],
  ])("refuses %s without exchanging anything", async (_, query) => {
    const response = await get(query)

    expect(finish).not.toHaveBeenCalled()
    expect(writeSessionToken).not.toHaveBeenCalled()
    expect(response.headers.get("location")).toBe("/login?error=google&next=%2Fcheckout")
  })

  it("refuses a state from another browser, or one whose cookie expired, without exchanging anything", async () => {
    taken.mockResolvedValue(null)

    const response = await get(`code=the-code&state=${STATE}`)

    expect(finish).not.toHaveBeenCalled()
    expect(response.headers.get("location")).toBe("/login?error=google")
  })

  it("goes back to Sign in quietly when Medusa refuses the sign-in, and reports anything else", async () => {
    finish.mockRejectedValueOnce(new FetchError("Authentication failed", "Unauthorized", 401))
    const refused = await get(`code=the-code&state=${STATE}`)
    expect(refused.headers.get("location")).toBe("/login?error=google&next=%2Fcheckout")
    expect(reportFailure).not.toHaveBeenCalled()

    const failure = new Error("backend down")
    finish.mockRejectedValueOnce(failure)
    await get(`code=the-code&state=${STATE}`)
    expect(reportFailure).toHaveBeenCalledWith("google_sign_in_failed", failure)
    expect(writeSessionToken).not.toHaveBeenCalled()
  })

  it("keeps the shopper signed in when the bag cannot move, and reports it", async () => {
    const failure = new Error("cart gone")
    vi.mocked(moveBagToCustomer).mockRejectedValueOnce(failure)

    const response = await get(`code=the-code&state=${STATE}`)

    expect(writeSessionToken).toHaveBeenCalledWith("customer-token")
    expect(reportFailure).toHaveBeenCalledWith("bag_transfer_failed", failure)
    expect(response.headers.get("location")).toBe("/checkout")
  })
})

describe("GET /login/google/callback, a connect run from Your details", () => {
  beforeEach(() => {
    taken.mockResolvedValue({ state: STATE, returnTo: "/account/details", intent: "connect" })
  })

  it("joins a Google account with the account's own email to it, keeps the session, and lands on Your details", async () => {
    sdk.auth.callback.mockResolvedValue(googleToken("Priya.Sen@Example.com"))

    const response = await get(`code=the-code&state=${STATE}`)

    expect(sdk.auth.callback).toHaveBeenCalledWith("customer", "google", {
      code: "the-code",
      state: STATE,
    })
    expect(readAccount).toHaveBeenCalledWith(SESSION)
    // The store's own route joins Google to the account signed in (ADR 0136).
    expect(sdk.client.fetch).toHaveBeenCalledWith("/store/customers/me/google", {
      method: "POST",
      headers: { "x-ak-client-ip": "203.0.113.7", authorization: "Bearer session-token" },
      body: { token: googleToken("Priya.Sen@Example.com") },
    })
    expect(writeSessionToken).not.toHaveBeenCalled()
    expect(moveBagToCustomer).not.toHaveBeenCalled()
    expect(finish).not.toHaveBeenCalled()
    expect(response.status).toBe(303)
    expect(response.headers.get("location")).toBe("/account/details")
  })

  it("makes nothing for a Google account with another email: the session stays, and Your details says so with no address in the path", async () => {
    sdk.auth.callback.mockResolvedValue(googleToken("work@example.com"))

    const response = await get(`code=the-code&state=${STATE}`)

    expect(sdk.client.fetch).not.toHaveBeenCalled()
    expect(sdk.auth.refresh).not.toHaveBeenCalled()
    expect(writeSessionToken).not.toHaveBeenCalled()
    expect(moveBagToCustomer).not.toHaveBeenCalled()
    expect(reportFailure).not.toHaveBeenCalled()
    expect(response.headers.get("location")).toBe("/account/details?google=other_email")
  })

  it("exchanges nothing once the session is gone, and lands on Your details, which asks to sign in", async () => {
    vi.mocked(readSession).mockResolvedValue(null)

    const response = await get(`code=the-code&state=${STATE}`)

    expect(sdk.auth.callback).not.toHaveBeenCalled()
    expect(finish).not.toHaveBeenCalled()
    expect(writeSessionToken).not.toHaveBeenCalled()
    expect(response.headers.get("location")).toBe("/account/details")
  })

  it("refuses a forged state without exchanging anything, back on Your details with its line", async () => {
    const response = await get(`code=the-code&state=${"b".repeat(64)}`)

    expect(sdk.auth.callback).not.toHaveBeenCalled()
    expect(response.headers.get("location")).toBe("/account/details?google=failed")
  })

  it("goes back to Your details with its line when Medusa refuses quietly, and reports anything else", async () => {
    sdk.auth.callback.mockRejectedValueOnce(
      new FetchError("Authentication failed", "Unauthorized", 401)
    )
    const refused = await get(`code=the-code&state=${STATE}`)
    expect(refused.headers.get("location")).toBe("/account/details?google=failed")
    expect(reportFailure).not.toHaveBeenCalled()

    const failure = new Error("backend down")
    sdk.auth.callback.mockRejectedValueOnce(failure)
    const failed = await get(`code=the-code&state=${STATE}`)
    expect(failed.headers.get("location")).toBe("/account/details?google=failed")
    expect(reportFailure).toHaveBeenCalledWith("google_connect_failed", failure)
    expect(writeSessionToken).not.toHaveBeenCalled()
  })
})

describe("GET /login/google/callback, the store's own", () => {
  it("sends the Admin's email back to Sign in in its own words, unreported", async () => {
    finish.mockRejectedValueOnce(new FetchError(customerMessage("admin_email"), "Forbidden", 403))

    const response = await get(`code=the-code&state=${STATE}`)

    expect(response.headers.get("location")).toBe("/login?error=admin_email&next=%2Fcheckout")
    expect(reportFailure).not.toHaveBeenCalled()
    expect(writeSessionToken).not.toHaveBeenCalled()
  })

  it("sends a password account's email that Google can't join back to Sign in, unreported", async () => {
    finish.mockRejectedValueOnce(new FetchError(customerMessage("account_exists"), "Conflict", 409))

    const response = await get(`code=the-code&state=${STATE}`)

    expect(response.headers.get("location")).toBe("/login?error=account_exists&next=%2Fcheckout")
    expect(reportFailure).not.toHaveBeenCalled()
  })
})
