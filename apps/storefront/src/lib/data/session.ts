import { connection } from "next/server"
import { cache } from "react"

import { claimsOf, customerIdOf } from "@/lib/account"
import { readSessionToken } from "@/lib/medusa/cookies"

// The signed-in shopper's session (ADR 0092): the token in the session cookie, read where a page
// renders, at request time. The token is read here, not checked: its signature is the backend's
// to check on every call it carries, so a forged or refused one opens nothing. A session only
// chooses a link, such as Checkout's: a page that needs the shopper, or reads their data, asks
// Medusa through `readCustomer`. A token that names no customer, or whose time has run out, is no
// session, so Checkout points at Sign in again on the day it ends.

/** A session as the cookie claims it. Never proof of who the shopper is: Medusa checks that. */
export type Session = Readonly<{ token: string; customerId: string }>

/** The session a token makes at an instant, in seconds since the epoch, or null. */
export function sessionOf(token: string | null | undefined, nowSeconds: number): Session | null {
  if (!token) return null
  try {
    const claims = claimsOf(token)
    const customerId = customerIdOf(claims)
    return customerId && claims.exp > nowSeconds ? { token, customerId } : null
  } catch {
    // A cookie this store didn't write: no session.
    return null
  }
}

/**
 * The signed-in shopper's session from the cookie, or null. React's cache shares it in one render.
 */
export const readSession = cache(async (): Promise<Session | null> => {
  // The request first: a render ahead of one, such as a link's prefetch with the cookies, stops
  // here, since Next.js refuses to read the clock while it prerenders.
  await connection()
  return sessionOf(await readSessionToken(), Date.now() / 1000)
})

/** The header a backend call made for the signed-in shopper carries. */
export const bearer = ({ token }: Pick<Session, "token">) => ({ authorization: `Bearer ${token}` })

/** That header. */
export type Bearer = ReturnType<typeof bearer>

/**
 * The header a cart call carries: the signed-in shopper's token, or none. Medusa answers a cart
 * that has a customer to that customer's token alone (ADR 0098).
 */
export async function sessionHeaders(): Promise<Bearer | undefined> {
  const session = await readSession()
  return session ? bearer(session) : undefined
}
