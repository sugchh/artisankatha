import { describe, expect, it } from "vitest"

import { registerRefusedPath, safeReturnPath } from "./auth-return-path"
// @ts-expect-error slice 52: Sign in has no way back yet
import { checkoutPath } from "./auth-return-path"
// @ts-expect-error slice 54: there is no Google sign-in yet
import { googleStartPath } from "./auth-return-path"
// @ts-expect-error slice 54: there is no Google sign-in yet
import { registerPath } from "./auth-return-path"
// @ts-expect-error slice 52: Sign in has no way back yet
import { signInPath } from "./auth-return-path"
// @ts-expect-error slice 54: there is no Google sign-in yet
import { signInRefusedPath } from "./auth-return-path"

// Where Register returns to, and the paths that carry it (ADR 0088). The old
// auth-return-path.test.ts comes whole: safeReturnPath and Register's refused path run, Sign in's
// way back and the checkout's link wait for Sign in made right (slice 52), and Google's paths
// wait for Google (slice 54).

describe("safeReturnPath", () => {
  it("keeps a path on this site, with its query and fragment", () => {
    expect(safeReturnPath("/checkout")).toBe("/checkout")
    expect(safeReturnPath("/shop?type=sarees#grid")).toBe("/shop?type=sarees#grid")
  })

  it("returns to the account for anything that could leave the site", () => {
    for (const value of [
      null,
      "",
      "https://evil.example/",
      "//evil.example/",
      "/\\evil.example",
      "/\t/evil.example",
      "javascript:alert(1)",
    ]) {
      expect(safeReturnPath(value)).toBe("/account")
    }
  })

  it("never returns to Sign in itself, which would start the sign-in again", () => {
    expect(safeReturnPath("/login")).toBe("/account")
    expect(safeReturnPath("/login/google?next=/bag")).toBe("/account")
    expect(safeReturnPath("/loginx")).toBe("/loginx")
    expect(safeReturnPath("/register")).toBe("/account")
    expect(safeReturnPath("/register/confirm")).toBe("/account")
  })
})

describe("signInRefusedPath", () => {
  it.skip("slice 54: goes back to Sign in with the neutral line, keeping a return path other than the account", () => {
    expect(signInRefusedPath("/account")).toBe("/login?error=google")
    expect(signInRefusedPath("/checkout")).toBe("/login?error=google&next=%2Fcheckout")
  })
})

describe("registerRefusedPath", () => {
  it("goes back to Register with the refusal's key, keeping a return path other than the account", () => {
    expect(registerRefusedPath("account_exists", "/checkout")).toBe(
      "/register?error=account_exists&next=%2Fcheckout"
    )
    expect(registerRefusedPath("password_common", "/account")).toBe(
      "/register?error=password_common"
    )
  })
})

describe("googleStartPath", () => {
  it.skip("slice 54: starts the sign-in carrying a return path other than the account", () => {
    expect(googleStartPath("/account")).toBe("/login/google")
    expect(googleStartPath("/checkout")).toBe("/login/google?next=%2Fcheckout")
    expect(registerPath("/account")).toBe("/register")
    expect(registerPath("/checkout")).toBe("/register?next=%2Fcheckout")
  })
})

describe("signInPath", () => {
  it.skip("slice 52: sends a signed-out visitor to Sign in, returning to the page they asked for", () => {
    expect(signInPath("/account?page=2")).toBe("/login?next=%2Faccount%3Fpage%3D2")
  })
})

describe("checkoutPath", () => {
  it.skip("slice 52: opens the checkout signed in, and Sign in, returning to the checkout, signed out", () => {
    expect(checkoutPath(true)).toBe("/checkout")
    expect(checkoutPath(false)).toBe("/login?next=%2Fcheckout")
  })
})

describe("safeReturnPath, the store's own", () => {
  it("returns to the account for a path whose dot segments leave a // once read", () => {
    for (const value of [
      "/.//evil.example",
      "/%2e//evil.example",
      "/a/..//evil.example",
      "/..//evil.example",
      "/./\t/evil.example",
    ]) {
      expect(safeReturnPath(value)).toBe("/account")
    }
    expect(safeReturnPath("/shop/../bag")).toBe("/bag")
  })
})
