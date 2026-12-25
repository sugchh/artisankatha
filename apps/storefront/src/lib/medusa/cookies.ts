import { createHash } from "node:crypto"

import { cookies } from "next/headers"
import { z } from "zod"

import { isToken, sessionCookie } from "@/lib/account"
import { cartCookie, isCartId } from "@/lib/bag"
import { env } from "@/lib/env"
import { StartedSignIn, googleSignInCookie } from "@/lib/google-sign-in"
import { isOrderLinkToken, orderCookie } from "@/lib/order"
import { doneLinksCookie, resetTokenCookie, typedEmailCookie } from "@/lib/password-form"
import { registrationCookie } from "@/lib/register-form"

/** The open cart's id from the shopper's cookie, or null when the cookie holds no cart id. */
export async function readCartId(): Promise<string | null> {
  // The request's cookies first. That call tells `next build` that this page needs a request.
  const jar = await cookies()
  const { name } = cartCookie(env().public.siteUrl)
  const id = jar.get(name)?.value
  return id && isCartId(id) ? id : null
}

/** Sets the cart cookie. Only a Server Function or a route handler can set a cookie. */
export async function writeCartId(id: string): Promise<void> {
  const { name, options } = cartCookie(env().public.siteUrl)
  const jar = await cookies()
  jar.set(name, id, options)
}

/** The signed-in shopper's token from the session cookie, or null when the cookie holds none. */
export async function readSessionToken(): Promise<string | null> {
  const jar = await cookies()
  const { name } = sessionCookie(env().public.siteUrl)
  const token = jar.get(name)?.value
  return token && isToken(token) ? token : null
}

/** Sets the session cookie to a shopper's token. Only a Server Function or a route handler can. */
export async function writeSessionToken(token: string): Promise<void> {
  const { name, options } = sessionCookie(env().public.siteUrl)
  const jar = await cookies()
  jar.set(name, token, options)
}

/** The token of the order link this browser opened, or undefined when the cookie holds none. */
export async function readOrderToken(): Promise<string | undefined> {
  const jar = await cookies()
  const token = jar.get(orderCookie(env().public.siteUrl).name)?.value
  return token && isOrderLinkToken(token) ? token : undefined
}

/** Keeps an order link's token for the order link's page (ADR 0145). Only a route handler can. */
export async function writeOrderToken(token: string): Promise<void> {
  const { name, options } = orderCookie(env().public.siteUrl)
  const jar = await cookies()
  jar.set(name, token, options)
}

/** A cookie as this module names it: its name, and the flags a browser keeps it under. */
type CookieOf = Readonly<{ name: string; options: Readonly<Record<string, unknown>> }>

/**
 * Drops cookies: each one empty, for 0 seconds, under its own name and flags, so the browser drops
 * its own. Only a Server Function or a route handler can.
 */
async function drop(...dropped: CookieOf[]): Promise<void> {
  const jar = await cookies()
  for (const { name, options } of dropped) jar.set(name, "", { ...options, maxAge: 0 })
}

/** Forgets a session Medusa refused: drops the session cookie alone, so the bag stays. */
export async function clearSessionToken(): Promise<void> {
  await drop(sessionCookie(env().public.siteUrl))
}

/** Forgets the cart: drops the cart cookie. The cart itself stays at Medusa. */
export async function clearCartId(): Promise<void> {
  await drop(cartCookie(env().public.siteUrl))
}

/**
 * Drops the order cookie: the exchange of a token the backend refused, so the page says where to
 * find the order rather than show an older one. Only a route handler can.
 */
export async function clearOrderToken(): Promise<void> {
  await drop(orderCookie(env().public.siteUrl))
}

/**
 * Sign out: drops the session cookie, the cart cookie, the order cookie and what Register and Sign
 * in kept, so the next person on a shared phone finds none of them. The marks of the password links
 * Save is done with stay: they name nobody, and keep the form from coming back (ADR 0196). Only a
 * Server Function can.
 */
export async function clearSession(): Promise<void> {
  const site = env().public.siteUrl
  await drop(
    sessionCookie(site),
    cartCookie(site),
    orderCookie(site),
    registrationCookie(site),
    typedEmailCookie(site),
    resetTokenCookie(site)
  )
}

/**
 * Keeps a Google sign-in's state, the path to return to and why it started until Google sends the
 * shopper back (ADR 0134, ADR 0136). Only a route handler can.
 */
export async function writeGoogleSignIn(started: StartedSignIn): Promise<void> {
  const { name, options } = googleSignInCookie(env().public.siteUrl)
  const jar = await cookies()
  jar.set(name, JSON.stringify(started), options)
}

/**
 * The Google sign-in this browser started, read once: the cookie goes with the read. Null without
 * one, or with one this store can't read. Only a route handler can.
 */
export async function takeGoogleSignIn(): Promise<StartedSignIn | null> {
  const cookie = googleSignInCookie(env().public.siteUrl)
  const value = (await cookies()).get(cookie.name)?.value
  await drop(cookie)
  if (!value) return null
  try {
    return StartedSignIn.parse(JSON.parse(value))
  } catch {
    return null
  }
}

/**
 * What Register keeps of a posted form: the names and email as typed, and the page to return to.
 * Once Medusa has the sign-in, its token too, which the code step confirms the code under, and
 * when the last code went, in seconds, which the step's countdown runs from (ADR 0130).
 */
const Registration = z.object({
  first_name: z.string(),
  last_name: z.string(),
  email: z.string(),
  next: z.string(),
  token: z.string().optional(),
  sent_at: z.number().optional(),
})

export type Registration = z.infer<typeof Registration>

/** Keeps what Register's form typed, for an hour, never the password. Only a Server Function can. */
export async function writeRegistration(registration: Registration): Promise<void> {
  const { name, options } = registrationCookie(env().public.siteUrl)
  const jar = await cookies()
  jar.set(name, JSON.stringify(registration), options)
}

/** What Register's form typed in this browser in the last hour, or null for no cookie it can read. */
export async function readRegistration(): Promise<Registration | null> {
  const jar = await cookies()
  const value = jar.get(registrationCookie(env().public.siteUrl).name)?.value
  if (!value) return null
  try {
    return Registration.parse(JSON.parse(value))
  } catch {
    // A cookie this store didn't write, or one written before its shape changed: nothing to fill.
    return null
  }
}

/** Drops what Register kept, once the account is made. Only a Server Function can. */
export async function clearRegistration(): Promise<void> {
  await drop(registrationCookie(env().public.siteUrl))
}

/** Keeps the email Sign in's form typed, for an hour, so a refused form comes back with it. */
export async function writeTypedEmail(email: string): Promise<void> {
  const { name, options } = typedEmailCookie(env().public.siteUrl)
  const jar = await cookies()
  jar.set(name, email, options)
}

/** The email Sign in's form typed in this browser in the last hour, or undefined. */
export async function readTypedEmail(): Promise<string | undefined> {
  const jar = await cookies()
  return jar.get(typedEmailCookie(env().public.siteUrl).name)?.value || undefined
}

/** Drops the typed email, once the shopper is signed in. Only a Server Function can. */
export async function clearTypedEmail(): Promise<void> {
  await drop(typedEmailCookie(env().public.siteUrl))
}

/**
 * Keeps a password link's token for its 15 minutes, once the link has been opened, so the address
 * bar, the history and any page's referrer never hold it (ADR 0131). Only a route handler can.
 */
export async function writeResetToken(token: string): Promise<void> {
  const { name, options } = resetTokenCookie(env().public.siteUrl)
  const jar = await cookies()
  jar.set(name, token, options)
}

/** The password link's token this browser opened, or undefined for none. */
export async function readResetToken(): Promise<string | undefined> {
  const jar = await cookies()
  const token = jar.get(resetTokenCookie(env().public.siteUrl).name)?.value
  return token && isToken(token) ? token : undefined
}

/** Drops the password link's token, once a link that can't work was opened. Only a route handler can. */
export async function clearResetToken(): Promise<void> {
  await drop(resetTokenCookie(env().public.siteUrl))
}

/** How many of them are kept, the newest: more than a shopper opens in a link's 15 minutes. */
const DONE_LINKS = 10

/** A link Save is done with as its cookie holds it, which gives neither the token nor its email away. */
const doneMark = (token: string) => createHash("sha256").update(token).digest("base64url")

async function readDoneLinks(): Promise<string[]> {
  const jar = await cookies()
  const value = jar.get(doneLinksCookie(env().public.siteUrl).name)?.value ?? ""
  return value.split(".").filter(Boolean)
}

/**
 * Remembers that Save is done with a password link: it saved a password through it, or refused it. So
 * the form never comes back for that link, even while the backend can't say what became of it, and
 * also once the email's link has written its token again (ADR 0196). Only a Server Function can.
 */
export async function markLinkDone(token: string): Promise<void> {
  const { name, options } = doneLinksCookie(env().public.siteUrl)
  const done = new Set([...(await readDoneLinks()), doneMark(token)])
  const jar = await cookies()
  jar.set(name, [...done].slice(-DONE_LINKS).join("."), options)
}

/** Whether Save is done with a password link in this browser. */
export async function isLinkDone(token: string): Promise<boolean> {
  return (await readDoneLinks()).includes(doneMark(token))
}
