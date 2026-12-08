import { describe, expect, it } from "vitest"

import { REGISTER_REFUSALS, refusalOf, registrationCookie } from "./register-form"
// @ts-expect-error slice 51: Register has no emailed code yet
import { CODE_ANSWERS } from "./register-form"
// @ts-expect-error slice 51: Register has no emailed code yet
import { codeStepPath } from "./register-form"
// @ts-expect-error slice 51: Register has no emailed code yet
import { resendSecondsLeft } from "./register-form"

// What Register says back (ADR 0088): a refusal travels in the address by its key alone, and the
// page reads back only a key it knows. The old register-form.test.ts comes whole. Its cases of the
// emailed code's step and countdown wait for the code (slice 51 in round 3), and its cases that
// read the answer for an email that signs in with Google wait for Google (slice 54). The store's
// own cases read the keys back and keep the registration cookie's flags.

describe("Register's refusals", () => {
  it.skip("slice 51: travel by key", () => {
    expect(codeStepPath("code")).toBe("/register/confirm?error=code")
    expect(codeStepPath("sent")).toBe("/register/confirm?sent=1")
  })

  it.skip("slice 54: are read back only when the page knows the key", () => {
    expect(refusalOf(REGISTER_REFUSALS, "signs_in_with_google")).toBe("signs_in_with_google")
    expect(refusalOf(REGISTER_REFUSALS, ["failed", "code"])).toBe("failed")
    expect(refusalOf(REGISTER_REFUSALS, "toString")).toBeNull()
    expect(refusalOf(CODE_ANSWERS, undefined)).toBeNull()
  })

  it.skip("slice 54: say the plain answer for an email that has an account, by how it signs in", () => {
    expect(REGISTER_REFUSALS.account_exists.message).toBe(
      "There's already an account with this email. Sign in, or set a new password."
    )
    // @ts-expect-error slice 54: no account signs in with Google yet
    expect(REGISTER_REFUSALS.signs_in_with_google.message).toBe("This email signs in with Google.")
  })
})

describe("resendSecondsLeft", () => {
  it.skip("slice 51: counts the minute from the last code, and nothing once it is up or with none sent", () => {
    expect(resendSecondsLeft(1_000, 1_018)).toBe(42)
    expect(resendSecondsLeft(1_000, 1_059.5)).toBe(1)
    expect(resendSecondsLeft(1_000, 1_060)).toBe(0)
    expect(resendSecondsLeft(undefined, 1_000)).toBe(0)
  })
})

describe("Register's keys", () => {
  it("are read back only when Register knows them, the first of a repeated key", () => {
    expect(refusalOf(REGISTER_REFUSALS, "password_common")).toBe("password_common")
    expect(refusalOf(REGISTER_REFUSALS, ["account_exists", "failed"])).toBe("account_exists")
    for (const key of [undefined, "", "toString", "signin", "<b>failed</b>"]) {
      expect(refusalOf(REGISTER_REFUSALS, key)).toBeNull()
    }
  })
})

describe("registrationCookie", () => {
  it("is hidden from scripts, stays on this site and lasts an hour", () => {
    expect(registrationCookie("http://localhost:3000")).toEqual({
      name: "ak_register",
      options: { httpOnly: true, sameSite: "lax", secure: false, path: "/", maxAge: 3_600 },
    })
  })

  it("is Secure, under the __Host- prefix, on an https site", () => {
    const { name, options } = registrationCookie("https://store.example")

    expect(name).toBe("__Host-ak_register")
    expect(options.secure).toBe(true)
  })
})
