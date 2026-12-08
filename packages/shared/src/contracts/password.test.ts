import { describe, expect, it } from "vitest"

// @ts-expect-error slice 55: there is no security check yet
import { FORGOT_TURNSTILE_ACTION, PasswordResetBody, SignInBody } from "./password"

// The old file comes whole (ADR 0093). Sign in's body runs; Forgot's waits for slice 53, and the
// security check's action name for slice 55.

describe("SignInBody", () => {
  it("lowercases and trims the email before any auth call, and keeps the password as typed", () => {
    expect(
      SignInBody.parse({ email: "  Asha.Sen@Example.COM ", password: " Quiet Lantern " })
    ).toEqual({ email: "asha.sen@example.com", password: " Quiet Lantern " })
  })

  it("refuses a body without an email or a password", () => {
    expect(SignInBody.safeParse({ email: "", password: "quietlantern" }).success).toBe(false)
    expect(SignInBody.safeParse({ email: "asha@example.com" }).success).toBe(false)
  })
})

describe("PasswordResetBody", () => {
  it.skip("slice 53: lowercases the identifier Medusa's reset looks the identity up by", () => {
    expect(PasswordResetBody.parse({ identifier: " Asha@Example.com" })).toEqual({
      identifier: "asha@example.com",
    })
    expect(PasswordResetBody.safeParse({ identifier: "asha" }).success).toBe(false)
  })
})

describe("FORGOT_TURNSTILE_ACTION", () => {
  it.skip("slice 55: is an action name Cloudflare accepts", () => {
    expect(FORGOT_TURNSTILE_ACTION).toMatch(/^[A-Za-z0-9_-]{1,32}$/)
  })
})
