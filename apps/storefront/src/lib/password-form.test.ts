import { describe, expect, it } from "vitest"

import { SIGN_IN_REFUSALS, typedEmailCookie } from "./password-form"
import { refusalOf } from "./register-form"

// What Sign in says back, the store's own cases (ADR 0092): a key the page knows, and the typed
// email's cookie.

describe("SIGN_IN_REFUSALS", () => {
  it("puts the one neutral line under the password, and the others above the form", () => {
    expect(SIGN_IN_REFUSALS.invalid_credentials.field).toBe("password")
    expect(SIGN_IN_REFUSALS.failed.field).toBeNull()
    expect(refusalOf(SIGN_IN_REFUSALS, "invalid_credentials")).toBe("invalid_credentials")
  })

  // Since lesson 119 Sign in knows account_exists too, after a Google sign-in it can't join (ADR
  // 0134), so Register's names_missing stands in for a key that belongs to another page.
  it.each([undefined, "", "constructor", "signin", "names_missing"])("knows no %j", (key) => {
    expect(refusalOf(SIGN_IN_REFUSALS, key)).toBeNull()
  })
})

describe("typedEmailCookie", () => {
  it("is hidden from scripts, stays on this site and lasts an hour", () => {
    expect(typedEmailCookie("http://localhost:3000")).toEqual({
      name: "ak_email",
      options: { httpOnly: true, sameSite: "lax", secure: false, path: "/", maxAge: 3_600 },
    })
  })

  it("is Secure, under the __Host- prefix, on an https site", () => {
    const { name, options } = typedEmailCookie("https://store.example")

    expect(name).toBe("__Host-ak_email")
    expect(options.secure).toBe(true)
  })
})
