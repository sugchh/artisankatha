import { describe, expect, it } from "vitest"

import {
  checkoutPath,
  registerPath,
  registerRefusedPath,
  recheckSessionPath,
  safeReturnPath,
  sessionEndedIn,
  signInAgainPath,
  signInPath,
  signInRefusedPath,
} from "./auth-return-path"
// @ts-expect-error slice 54: there is no Google sign-in yet
import { googleStartPath } from "./auth-return-path"

// Where Sign in and Register return to, and the paths that carry it (ADR 0088, ADR 0092). The old
// auth-return-path.test.ts comes whole: safeReturnPath, Register's refused path, Sign in's way
// back and the checkout's link run, and Google's paths wait for Google (slice 54). The way through
// /login/ended is the store's own (ADR 0094).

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
    // @ts-expect-error slice 54: a refusal's key has no default until Google signs in
    expect(signInRefusedPath("/account")).toBe("/login?error=google")
    // @ts-expect-error slice 54: a refusal's key has no default until Google signs in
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
  it("sends a signed-out visitor to Sign in, returning to the page they asked for", () => {
    expect(signInPath("/account?page=2")).toBe("/login?next=%2Faccount%3Fpage%3D2")
  })
})

describe("checkoutPath", () => {
  it("opens the checkout signed in, and Sign in, returning to the checkout, signed out", () => {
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

describe("the way through /login/ended, the store's own", () => {
  it("goes to /login/ended, then to Sign in, which says the session ended, each keeping the way back", () => {
    expect(recheckSessionPath("/account")).toBe("/login/ended")
    expect(recheckSessionPath("/checkout")).toBe("/login/ended?next=%2Fcheckout")
    expect(signInAgainPath("/account")).toBe("/login?session=ended")
    expect(signInAgainPath("/checkout")).toBe("/login?session=ended&next=%2Fcheckout")
  })

  it("reads the session's end from Sign in's address, and nothing else", () => {
    expect(sessionEndedIn({ session: "ended" })).toBe(true)
    expect(sessionEndedIn({ session: ["ended", "x"] })).toBe(true)
    expect(sessionEndedIn({ session: "over" })).toBe(false)
    expect(sessionEndedIn({})).toBe(false)
  })
})
