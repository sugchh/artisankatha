import { beforeEach, describe, expect, it, vi } from "vitest"

import { clearResetToken, writeResetToken } from "@/lib/medusa/cookies"

import { GET } from "./route"

// The password email's link (ADR 0131): the token in the
// path moves into the short-lived reset cookie and the answer is a 303 to
// the page, so the token leaves the address bar, the history and the
// Referer at once. The page reads it from the cookie; whether it is still
// good is Medusa's to say when the password is saved.

// The route reads the link's claims through lib/password, whose calls are server-only.
vi.mock("server-only", () => ({}))
vi.mock("@/lib/medusa/cookies", () => ({ clearResetToken: vi.fn(), writeResetToken: vi.fn() }))

const get = (token: string) =>
  GET(new Request(`http://storefront.localhost:8080/reset-password/${token}`), {
    params: Promise.resolve({ token }),
  })

beforeEach(() => {
  vi.clearAllMocks()
})

/** A password link's token for an email, live for its 15 minutes, as Medusa's reset signs one. */
const linkFor = (email: string, exp = Date.now() / 1000 + 900) =>
  `head.${Buffer.from(JSON.stringify({ purpose: "reset", entity_id: email, exp })).toString("base64url")}.sig`

describe("GET /reset-password/[token]", () => {
  it("moves the token into the reset cookie and answers 303 to the page, never stored", async () => {
    const token = linkFor("asha@example.com")
    const response = await get(token)

    expect(writeResetToken).toHaveBeenCalledWith(token)
    expect(response.status).toBe(303)
    expect(response.headers.get("location")).toBe("/reset-password")
    expect(response.headers.get("cache-control")).toBe("no-store")
  })

  // ADR 0131: the old route kept any token. This one keeps only a live link for an email, so a
  // made-up link can't put words of its own on the page.
  it("keeps nothing that isn't a live password link for an email, and answers the same 303", async () => {
    for (const token of [
      "head.body.sig",
      linkFor("asha@example.com", Date.now() / 1000 - 1),
      linkFor("Free money at evil.example"),
    ]) {
      const response = await get(token)
      expect(response.status).toBe(303)
      expect(response.headers.get("location")).toBe("/reset-password")
    }
    expect(writeResetToken).not.toHaveBeenCalled()
  })

  // ADR 0196: with the earlier link's cookie left, an expired link would open the earlier one's form.
  it("lets go of the link opened before when this one can't work, so the page is about this one", async () => {
    await get(linkFor("asha@example.com", Date.now() / 1000 - 1))
    expect(clearResetToken).toHaveBeenCalledTimes(1)

    await get(linkFor("asha@example.com"))
    expect(clearResetToken).toHaveBeenCalledTimes(1)
  })
})
