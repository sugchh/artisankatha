import { describe, expect, it } from "vitest"

import { RegisterBody } from "./registration"

describe("RegisterBody", () => {
  it("lowercases and trims the email before any auth call, and keeps the password as typed", () => {
    expect(
      RegisterBody.parse({ email: "  Asha.Sen@Example.COM ", password: " Quiet Lantern " })
    ).toEqual({
      email: "asha.sen@example.com",
      password: " Quiet Lantern ",
    })
  })

  it("refuses a body without a real email or a password", () => {
    expect(RegisterBody.safeParse({ email: "asha", password: "quietlantern" }).success).toBe(false)
    expect(RegisterBody.safeParse({ email: "asha@example.com" }).success).toBe(false)
  })
})
