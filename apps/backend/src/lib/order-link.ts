import { createHmac, timingSafeEqual } from "node:crypto"

import { ORDER_EMAIL_LINK_DAYS } from "@artisankatha/shared"
import { MedusaError } from "@medusajs/framework/utils"

import { config } from "../config/env"

// The order link's token (ADR 0145): an HMAC under ORDER_LINK_SECRET that binds the order, the
// scope and an expiry, so whoever holds the link opens that order without signing in. Every order
// email to the shopper mints one at send time that works for 7 days, and the storefront keeps it
// in its order cookie once the link is opened. Both reach `GET /store/order-links/:token`, where
// the token alone opens the order. The payload is plain base64url JSON, so a token says nothing
// its holder doesn't already know, and the check compares the signature in constant time before
// it reads the payload.

type OrderTokenScope = "view"

type OrderToken = Readonly<{ order_id: string; scope: OrderTokenScope }>

type Payload = Readonly<{ o: string; s: OrderTokenScope; e: number }>

const DAY_MS = 86_400_000

function secret(): string {
  if (config.phase !== "run") {
    throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "medusa build signs no order link")
  }
  return config.orderLinkSecret
}

function sign(body: string, key: string): string {
  return createHmac("sha256", key).update(body).digest("base64url")
}

/** The token an order email links to: the order, the view scope, and an expiry 7 days after `now`. */
export function orderEmailToken(orderId: string, now: Date, key: string = secret()): string {
  const expiry = Math.floor((now.getTime() + ORDER_EMAIL_LINK_DAYS * DAY_MS) / 1000)
  const payload: Payload = { o: orderId, s: "view", e: expiry }
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url")
  return `${body}.${sign(body, key)}`
}

/**
 * The order and scope a token names, or null for anything else: a token that is not two parts,
 * whose signature is not this key's, whose payload is not the shape above with a whole number of
 * seconds for its expiry, or whose expiry has passed.
 */
export function verifyOrderToken(
  token: string,
  now: Date,
  key: string = secret()
): OrderToken | null {
  const parts = token.split(".")
  if (parts.length !== 2) return null
  const [body, signature] = parts as [string, string]
  const expected = Buffer.from(sign(body, key))
  const given = Buffer.from(signature)
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null

  let payload: unknown
  try {
    payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"))
  } catch {
    return null
  }
  if (typeof payload !== "object" || payload === null) return null
  const { o, s, e } = payload as Partial<Record<keyof Payload, unknown>>
  if (typeof o !== "string" || o === "" || s !== "view") return null
  // A whole number of seconds: a signed 1e400 reads as Infinity, which would never expire.
  if (typeof e !== "number" || !Number.isSafeInteger(e)) return null
  if (e <= Math.floor(now.getTime() / 1000)) return null
  return { order_id: o, scope: s }
}
