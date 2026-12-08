// @ts-expect-error slice 51: the shared package has no emailed code yet
import { CLIENT_IP_HEADER, EMAIL_CODE } from "@artisankatha/shared"
import { beforeEach, describe, expect, it, vi } from "vitest"

// @ts-expect-error slice 51: the client is medusa() here, and the code's case renames it
import { medusaSdk } from "@/lib/medusa/sdk"

// @ts-expect-error slice 51: Register has no emailed code yet
import { sendEmailCode } from "./register"

// Register's calls to Medusa. The old register.test.ts comes whole: its one case, a code email
// asked for under the registration's token with the shopper's address, waits for the emailed code
// (slice 51 in round 3).

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-ak-edge-ip": "203.0.113.7" }),
}))
vi.mock("@/lib/medusa/sdk", () => ({ medusaSdk: vi.fn() }))

const sdk = { auth: { verification: { request: vi.fn() } } }

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(medusaSdk).mockReturnValue(sdk as never)
})

describe("sendEmailCode", () => {
  it.skip("slice 51: asks for a code to the registration's email under its token, with the shopper's address", async () => {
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
