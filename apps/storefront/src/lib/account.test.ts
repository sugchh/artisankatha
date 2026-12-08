import { describe, expect, it } from "vitest"

import { askedSignIn, isEmail, isToken, refusalMessage, sessionCookie } from "./account"

/** A form as a browser posts it: every field is text. */
function form(fields: Record<string, string>): FormData {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) data.set(name, value)
  return data
}

const asha = { email: "asha@example.com", password: "correct horse" }

describe("isEmail", () => {
  it("takes one plain address", () => {
    expect(isEmail("asha@example.com")).toBe(true)
  })

  it.each([
    ["an email with no @", "asha.example.com"],
    ["an email with a space in it", "asha rao@example.com"],
    ["an email longer than 254 characters", `${"a".repeat(243)}@example.com`],
  ])("refuses %s", (_, text) => {
    expect(isEmail(text)).toBe(false)
  })
})

describe("askedSignIn", () => {
  it("writes the email in lower case, and keeps the password as typed", () => {
    const typed = form({ email: " Asha@Example.COM ", password: " correct horse " })

    expect(askedSignIn(typed)).toEqual({ email: asha.email, password: " correct horse " })
  })

  it("asks no minimum of a password that exists", () => {
    expect(askedSignIn(form({ email: asha.email, password: "short" }))).not.toBeNull()
  })

  it.each([
    ["no email", { email: " " }],
    ["no password", { password: "" }],
    ["a password of 129 characters", { password: "x".repeat(129) }],
  ])("refuses %s", (_, change) => {
    const { email, password } = { ...asha, ...change }

    expect(askedSignIn(form({ email, password }))).toBeNull()
  })
})

describe("sessionCookie", () => {
  it("is hidden from scripts, stays on this site and lasts one day, as Medusa's token does", () => {
    expect(sessionCookie("http://localhost:3000")).toEqual({
      name: "ak_jwt",
      options: { httpOnly: true, sameSite: "lax", secure: false, path: "/", maxAge: 86_400 },
    })
  })

  it("is Secure, under the __Host- prefix, on an https site", () => {
    const { name, options } = sessionCookie("https://store.example")

    expect(name).toBe("__Host-ak_jwt")
    expect(options.secure).toBe(true)
  })
})

describe("isToken", () => {
  it("accepts three runs of letters, digits, - and _ with a dot between them", () => {
    expect(isToken("eyJhbGciOiJIUzI1NiJ9.eyJhY3Rvcl9pZCI6IiJ9.c2lnbmF0dXJl-_")).toBe(true)
  })

  it.each(["", "abc", "a.b", "a.b.c.d", "a.b.c d", "a.b.c\r\nx: 1"])("refuses %j", (text) => {
    expect(isToken(text)).toBe(false)
  })
})

describe("refusalMessage", () => {
  it("has Sign in's one sentence", () => {
    expect(refusalMessage("signin")).toMatch(/don't match/)
  })

  // Register's keys are its own (register-form.ts), so Sign in shows none of their sentences.
  it.each([undefined, "", "constructor", "taken", "account_exists", ["signin", "taken"]])(
    "has none for %j",
    (key) => {
      expect(refusalMessage(key)).toBeNull()
    }
  )
})
