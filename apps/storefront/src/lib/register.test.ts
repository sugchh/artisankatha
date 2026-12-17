import { CLIENT_IP_HEADER, EMAIL_CODE, TURNSTILE_TOKEN_HEADER } from "@artisankatha/shared"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { medusa } from "@/lib/medusa/sdk"

import { sendEmailCode, startRegistration } from "./register"

// Register's calls to Medusa. The old register.test.ts comes whole: its one case, a code email
// asked for under the registration's token with the shopper's address, runs since lesson 118 (ADR
// 0130), with the store's client, medusa(), where the old one was medusaSdk(). The store's own
// case: the first call carries the shopper's address (ADR 0091) and the security check's token
// (ADR 0135).

vi.mock("server-only", () => ({}))
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-ak-edge-ip": "203.0.113.7" }),
}))
vi.mock("@/lib/medusa/sdk", () => ({ medusa: vi.fn() }))

const sdk = { auth: { verification: { request: vi.fn() } } }

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(medusa).mockReturnValue(sdk as never)
})

describe("sendEmailCode", () => {
  it("asks for a code to the registration's email under its token, with the shopper's address", async () => {
    await sendEmailCode("registration-token", "asha@example.com")

    expect(sdk.auth.verification.request).toHaveBeenCalledWith(
      {
        entity_id: "asha@example.com",
        entity_type: EMAIL_CODE.entity_type,
        code_provider: EMAIL_CODE.provider,
      },
      { [CLIENT_IP_HEADER]: "203.0.113.7", authorization: "Bearer registration-token" }
    )
  })
})

describe("startRegistration", () => {
  it("registers through the SDK's fetch with the edge's address and the security check's token, and answers the token", async () => {
    const fetch = vi.fn(async () => ({ token: "registration-token" }))
    vi.mocked(medusa).mockReturnValue({ client: { fetch } } as never)
    const credentials = { email: "asha@example.com", password: "quiet-lantern-river" }

    expect(await startRegistration({ ...credentials, turnstileToken: "turnstile-token" })).toBe(
      "registration-token"
    )
    expect(fetch).toHaveBeenCalledWith("/auth/customer/emailpass/register", {
      method: "POST",
      body: credentials,
      headers: { [CLIENT_IP_HEADER]: "203.0.113.7", [TURNSTILE_TOKEN_HEADER]: "turnstile-token" },
    })
  })
})
