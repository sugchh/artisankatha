import { createHmac } from "node:crypto"

import { ORDER_EMAIL_LINK_DAYS } from "@artisankatha/shared"

import { orderEmailToken, verifyOrderToken } from "../order-link"

// The signed order view token (04 D.3, E.1; 03 §3.2.2): minted under a key,
// read back under the same key for as long as it lives, and refused under
// another key, with a changed payload or signature, in any other shape, and
// after its expiry.
//
// The old store's file whole. The old store minted a 24-hour token for the order cookie as the
// order was placed, and the email's 7-day token. Here every order is an account's, so the order
// cookie only ever holds the email's token (ADR 0145): the cases of the 24-hour token read the
// email's, its lifetime to the second included.

const KEY = "unit-test-order-link-secret-0123456789abcdef"
const OTHER_KEY = "another-order-link-secret-0123456789abcdef"
const NOW = new Date("2026-10-03T09:00:00.000Z")
const HOUR_MS = 3_600_000

describe("order view token", () => {
  it("names the order and the view scope for 7 days, and nothing after", () => {
    const token = orderEmailToken("order_01", NOW, KEY)
    const lifetime = ORDER_EMAIL_LINK_DAYS * 24 * HOUR_MS

    expect(token).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/)
    expect(verifyOrderToken(token, NOW, KEY)).toEqual({ order_id: "order_01", scope: "view" })
    expect(verifyOrderToken(token, new Date(NOW.getTime() + lifetime - 1000), KEY)).toEqual({
      order_id: "order_01",
      scope: "view",
    })
    expect(verifyOrderToken(token, new Date(NOW.getTime() + lifetime), KEY)).toBeNull()
  })

  it("lives 7 days in an email, and keeps the order secret from the URL only as far as the signature does", () => {
    const token = orderEmailToken("order_01", NOW, KEY)
    const sixDays = new Date(NOW.getTime() + 6 * 24 * HOUR_MS)
    const eightDays = new Date(NOW.getTime() + (ORDER_EMAIL_LINK_DAYS + 1) * 24 * HOUR_MS)

    expect(verifyOrderToken(token, sixDays, KEY)).toEqual({ order_id: "order_01", scope: "view" })
    expect(verifyOrderToken(token, eightDays, KEY)).toBeNull()
  })

  it("refuses another key's token, a changed payload, a changed signature and any other shape", () => {
    const token = orderEmailToken("order_01", NOW, KEY)
    const [body, signature] = token.split(".") as [string, string]
    const forged = Buffer.from(
      JSON.stringify({ o: "order_02", s: "view", e: 4_000_000_000 })
    ).toString("base64url")

    expect(verifyOrderToken(token, NOW, OTHER_KEY)).toBeNull()
    expect(verifyOrderToken(`${forged}.${signature}`, NOW, KEY)).toBeNull()
    expect(verifyOrderToken(`${body}.${signature.slice(0, -1)}x`, NOW, KEY)).toBeNull()
    expect(verifyOrderToken(body, NOW, KEY)).toBeNull()
    expect(verifyOrderToken(`${token}.extra`, NOW, KEY)).toBeNull()
    expect(verifyOrderToken("", NOW, KEY)).toBeNull()
  })

  it("refuses a signed payload of another shape or scope", () => {
    // Signed exactly as the helper signs, with the same key, so only the
    // payload's shape is in question.
    const signed = (payload: unknown) => {
      const body = Buffer.from(JSON.stringify(payload)).toString("base64url")
      return `${body}.${createHmac("sha256", KEY).update(body).digest("base64url")}`
    }
    const far = 4_000_000_000

    expect(verifyOrderToken(signed({ o: "order_01", s: "view", e: far }), NOW, KEY)).toEqual({
      order_id: "order_01",
      scope: "view",
    })
    expect(verifyOrderToken(signed("view"), NOW, KEY)).toBeNull()
    expect(verifyOrderToken(signed({ s: "view", e: far }), NOW, KEY)).toBeNull()
    expect(verifyOrderToken(signed({ o: "", s: "view", e: far }), NOW, KEY)).toBeNull()
    expect(verifyOrderToken(signed({ o: "order_01", s: "edit", e: far }), NOW, KEY)).toBeNull()
    expect(verifyOrderToken(signed({ o: "order_01", s: "view", e: "soon" }), NOW, KEY)).toBeNull()
  })
})

// The store's own case: an expiry is a whole number of seconds, so a payload signed with 1e400,
// which JSON reads as Infinity, never opens an order for ever.
describe("order view token's expiry", () => {
  it("refuses a signed expiry that is no whole number of seconds", () => {
    const signed = (json: string) => {
      const body = Buffer.from(json).toString("base64url")
      return `${body}.${createHmac("sha256", KEY).update(body).digest("base64url")}`
    }

    expect(verifyOrderToken(signed('{"o":"order_01","s":"view","e":1e400}'), NOW, KEY)).toBeNull()
    expect(
      verifyOrderToken(signed('{"o":"order_01","s":"view","e":4000000000.5}'), NOW, KEY)
    ).toBeNull()
    expect(
      verifyOrderToken(signed('{"o":"order_01","s":"view","e":4000000000}'), NOW, KEY)
    ).toEqual({ order_id: "order_01", scope: "view" })
  })
})
