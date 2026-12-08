import { describe, expect, it } from "vitest"

import { sessionOf } from "./session"

// The session a token makes (ADR 0092). The old session.test.ts comes whole. Medusa's token lasts
// one day here, and its 30 days come with lesson 89, so its first case's name runs ahead of it.

const tokenWith = (claims: object) =>
  ["e30", Buffer.from(JSON.stringify(claims)).toString("base64url"), "signature"].join(".")

describe("sessionOf", () => {
  const now = 1_800_000_000

  it("is the customer's session while the token names a customer and its 30 days run", () => {
    const token = tokenWith({ actor_type: "customer", actor_id: "cus_01", exp: now + 60 })
    expect(sessionOf(token, now)).toEqual({ token, customerId: "cus_01" })
  })

  it("is no session without a token, once it expires, before the account exists, or for another actor", () => {
    expect(sessionOf(undefined, now)).toBeNull()
    expect(sessionOf("not-a-token", now)).toBeNull()
    expect(
      sessionOf(tokenWith({ actor_type: "customer", actor_id: "cus_01", exp: now }), now)
    ).toBeNull()
    expect(
      sessionOf(tokenWith({ actor_type: "customer", actor_id: "", exp: now + 60 }), now)
    ).toBeNull()
    expect(
      sessionOf(tokenWith({ actor_type: "user", actor_id: "user_01", exp: now + 60 }), now)
    ).toBeNull()
  })
})
