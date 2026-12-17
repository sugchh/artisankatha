import { describe, expect, it } from "vitest"

import {
  GOOGLE_CONNECT_PATH,
  StartedSignIn,
  googleIntentOf,
  googleRefusedPath,
  googleSignInCookie,
} from "./google-sign-in"

// The Google sign-in cookie, the store's own cases (ADR 0134): hidden from scripts, sent back when
// Google returns the shopper from its own site, and gone with Medusa's 20 minutes. Since lesson 121
// it keeps why the sign-in started (ADR 0136).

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

describe("StartedSignIn", () => {
  it("keeps why the sign-in started, a sign-in or Your details' Connect Google, and reads no other", () => {
    const connect = { state: "s1", returnTo: "/account/details", intent: "connect" }

    expect(StartedSignIn.parse(connect)).toEqual(connect)
    expect(StartedSignIn.safeParse({ ...connect, intent: "admin" }).success).toBe(false)
    expect(StartedSignIn.safeParse({ state: "s1", returnTo: "/account" }).success).toBe(false)
  })
})

describe("Connect Google's paths, the store's own", () => {
  it("starts Connect Google as a connect run, and reads any other intent as a sign-in", () => {
    expect(GOOGLE_CONNECT_PATH).toBe("/login/google?intent=connect")
    expect(googleIntentOf("connect")).toBe("connect")
    expect(googleIntentOf("sign-in")).toBe("sign-in")
    expect(googleIntentOf(null)).toBe("sign-in")
    expect(googleIntentOf("admin")).toBe("sign-in")
  })

  it("sends a run that didn't finish back where it started, with its line", () => {
    expect(googleRefusedPath({ intent: "connect", returnTo: "/account/details" })).toBe(
      "/account/details?google=failed"
    )
    expect(googleRefusedPath({ intent: "sign-in", returnTo: "/checkout" })).toBe(
      "/login?error=google&next=%2Fcheckout"
    )
  })
})
