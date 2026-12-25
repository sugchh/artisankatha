import { beforeEach, describe, expect, it, vi } from "vitest"

import { orderCookie } from "@/lib/order"

import {
  clearOrderToken,
  clearSession,
  markLinkDone,
  isLinkDone,
  readOrderToken,
  writeOrderToken,
} from "./cookies"

// The order cookie's reads and drops (ADR 0145): the link's exchange keeps the token of the order
// email's link the shopper opened, or drops it for a token the backend refused; the order link's
// page reads it back only when it has a token's shape; Sign out drops it with the session and the
// cart. Its name and flags are lib/order.ts's, and tested there.
//
// The old store's lib/medusa/cookies.test.ts named every cookie in one list (COOKIES, cookieFor).
// This store names each cookie beside its own rule and tests it there, so the old file's order
// cookie case is in lib/order.test.ts, its name and flags unchanged: its cart and session cases are
// lib/bag.test.ts's and lib/account.test.ts's, and its attempt cookie waits for Razorpay's
// redirect return (slice 60). The cases here are the store's own.

// The request's cookies, as a route handler or a Server Function holds them.
const jar = vi.hoisted(() => ({ values: new Map<string, string>(), set: vi.fn() }))
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      jar.values.has(name) ? { name, value: jar.values.get(name) } : undefined,
    set: jar.set,
  }),
}))
vi.mock("@/lib/env", () => ({ env: () => ({ public: { siteUrl: "https://artisankatha.com" } }) }))

beforeEach(() => {
  jar.values.clear()
  jar.set.mockClear()
})

describe("the order cookie's token", () => {
  it("is read as the cookie holds it, and as none without the cookie", async () => {
    expect(await readOrderToken()).toBeUndefined()
    jar.values.set("__Host-ak_order", "body.sig")
    expect(await readOrderToken()).toBe("body.sig")
  })

  it("is read as none when the cookie holds anything but a token's shape", async () => {
    for (const value of ["", "forged", "a.b.c", "body.sig/x", "../../admin"]) {
      jar.values.set("__Host-ak_order", value)
      expect(await readOrderToken()).toBeUndefined()
    }
  })

  it("is kept under the cookie's name and flags, and dropped under the same", async () => {
    const { name, options } = orderCookie("https://artisankatha.com")
    await writeOrderToken("body.sig")
    expect(jar.set).toHaveBeenCalledWith(name, "body.sig", options)
    await clearOrderToken()
    expect(jar.set).toHaveBeenLastCalledWith(name, "", { ...options, maxAge: 0 })
  })
})

// The password links that Save is done with (ADR 0196): one it saved a password through, or refused.
describe("the password links Save is done with", () => {
  /** Marks a link as a browser would hold it, whose cookie the next read finds. */
  const mark = async (token: string) => {
    await markLinkDone(token)
    const [name, value, options] = jar.set.mock.calls.at(-1)!
    jar.values.set(name, value)
    return { name, value, options }
  }

  it("holds a link Save is done with, for the 15 minutes any link has, and never its token", async () => {
    expect(await isLinkDone("head.asha.sig")).toBe(false)

    const { name, value, options } = await mark("head.asha.sig")

    expect(name).toBe("__Host-ak_reset_done")
    expect(value).not.toContain("asha")
    expect(options).toEqual({
      httpOnly: true,
      sameSite: "lax",
      secure: true,
      path: "/",
      maxAge: 15 * 60,
    })
    expect(await isLinkDone("head.asha.sig")).toBe(true)
    expect(await isLinkDone("head.other.sig")).toBe(false)
  })

  it("holds an older link beside a newer one, the newest ten", async () => {
    const links = Array.from({ length: 11 }, (_, index) => `head.link${index}.sig`)
    for (const link of links) await mark(link)

    const done = await Promise.all(links.map(isLinkDone))
    expect(done).toEqual([false, ...Array<boolean>(10).fill(true)])
  })

  it("reads a cookie the store didn't write as no link's", async () => {
    jar.values.set("__Host-ak_reset_done", "..x")
    expect(await isLinkDone("head.asha.sig")).toBe(false)
  })
})

describe("clearSession", () => {
  it("drops the order cookie with the session and the cart, and what Register and Sign in kept", async () => {
    await clearSession()
    expect(jar.set.mock.calls.map(([name, value, { maxAge }]) => [name, value, maxAge])).toEqual([
      ["__Host-ak_jwt", "", 0],
      ["__Host-ak_cart", "", 0],
      ["__Host-ak_order", "", 0],
      ["__Host-ak_register", "", 0],
      ["__Host-ak_email", "", 0],
      ["__Host-ak_reset", "", 0],
    ])
  })
})
