import { describe, expect, it } from "vitest"

import { askedAccount, askedSignIn, isToken, refusalMessage, sessionCookie } from "./account"

/** A form as a browser posts it: every field is text. */
function form(fields: Record<string, string>): FormData {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) data.set(name, value)
  return data
}

const asha = {
  first_name: "Asha",
  last_name: "Rao",
  email: "asha@example.com",
  password: "correct horse",
}

describe("askedAccount", () => {
  it("trims the names and the email, and writes the email in lower case", () => {
    const typed = form({ ...asha, first_name: " Asha ", email: " Asha@Example.COM " })

    expect(askedAccount(typed)).toEqual(asha)
  })

  it("keeps a password as typed, with its spaces", () => {
    const spaced = " correct horse "

    expect(askedAccount(form({ ...asha, password: spaced }))?.password).toBe(spaced)
  })

  it.each([
    ["no first name", { first_name: " " }],
    ["a last name of 61 letters", { last_name: "x".repeat(61) }],
    ["an email with no @", { email: "asha.example.com" }],
    ["an email with a space in it", { email: "asha rao@example.com" }],
    ["a password of 7 characters", { password: "1234567" }],
    ["a password of 129 characters", { password: "x".repeat(129) }],
  ])("refuses %s", (_, change) => {
    expect(askedAccount(form({ ...asha, ...change }))).toBeNull()
  })

  it("refuses a form with no password field", () => {
    const posted = form(asha)
    posted.delete("password")

    expect(askedAccount(posted)).toBeNull()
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
  it("has a sentence for each of Register's two refusals, and one for Sign in's", () => {
    expect(refusalMessage("details")).toMatch(/^Check /)
    expect(refusalMessage("taken")).toMatch(/already has an account/)
    expect(refusalMessage("signin")).toMatch(/don't match/)
  })

  it.each([undefined, "", "constructor", "<b>taken</b>", ["taken", "details"]])(
    "has none for %j",
    (key) => {
      expect(refusalMessage(key)).toBeNull()
    }
  )
})
