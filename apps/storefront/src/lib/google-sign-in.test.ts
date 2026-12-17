import { describe, expect, it } from "vitest"

import { googleSignInCookie } from "./google-sign-in"

// The Google sign-in cookie, the store's own cases (ADR 0134): hidden from scripts, sent back when
// Google returns the shopper from its own site, and gone with Medusa's 20 minutes.

describe("googleSignInCookie", () => {
  it("is hidden from scripts, rides Google's way back to this site, and lasts 20 minutes", () => {
    expect(googleSignInCookie("http://localhost:3000")).toEqual({
      name: "ak_google",
      options: { httpOnly: true, sameSite: "lax", secure: false, path: "/", maxAge: 1_200 },
    })
  })

  it("is Secure, under the __Host- prefix, on an https site", () => {
    const { name, options } = googleSignInCookie("https://store.example")

    expect(name).toBe("__Host-ak_google")
    expect(options.secure).toBe(true)
  })
})
