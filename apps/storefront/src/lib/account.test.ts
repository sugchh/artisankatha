import { describe, expect, it } from "vitest"

import { isToken, sessionCookie } from "./account"

describe("sessionCookie", () => {
  it("is hidden from scripts, stays on this site and lasts 30 days, as Medusa's token does", () => {
    expect(sessionCookie("http://localhost:3000")).toEqual({
      name: "ak_jwt",
      options: { httpOnly: true, sameSite: "lax", secure: false, path: "/", maxAge: 2_592_000 },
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
