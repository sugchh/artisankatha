import { createHash } from "node:crypto"

import { cookies } from "next/headers"
import { z } from "zod"

import { isToken, sessionCookie } from "@/lib/account"
import { cartCookie, isCartId } from "@/lib/bag"
import { payingCookie } from "@/lib/confirming"
import { env } from "@/lib/env"
import { StartedSignIn, googleSignInCookie } from "@/lib/google-sign-in"
import { isOrderLinkToken, orderCookie } from "@/lib/order"
import {
  OPENED_LINKS,
  doneLinksCookie,
  resetTokenCookie,
  typedEmailCookie,
} from "@/lib/password-form"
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

/**
 * Signs a shopper in: sets the session cookie to their token, and drops the payment that Sign in named
 * (ADR 0204). Only a Server Function or a route handler can.
 */
export async function writeSessionToken(token: string): Promise<void> {
  const site = env().public.siteUrl
  const { name, options } = sessionCookie(site)
  const jar = await cookies()
  jar.set(name, token, options)
  await drop(payingCookie(site))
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

/**
 * Forgets the cart: drops the cart cookie. The cart itself stays at Medusa. Told which bag became an order,
 * it drops the cookie only while that names this bag, so a bag filled since stays (ADR 0203).
 */
export async function clearCartId(ordered?: string): Promise<void> {
  if (ordered !== undefined && (await readCartId()) !== ordered) return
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
 * in kept, so the next person on a shared phone finds none of them. The payment that Pay started stays,
 * for a shopper who signed out while paying (ADR 0204). The marks of the password links Save is done
 * with stay too: they name nobody, and keep the form from coming back (ADR 0215). Only a Server
 * Function can.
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

/** Keeps the id of the attempt that Pay started, for an hour (ADR 0204). Only a Server Function can. */
export async function writePayingAttempt(attemptId: string): Promise<void> {
  const { name, options } = payingCookie(env().public.siteUrl)
  const jar = await cookies()
  jar.set(name, attemptId, options)
}

/** The attempt that Pay started in this browser in the last hour, or undefined. */
export async function readPayingAttempt(): Promise<string | undefined> {
  const jar = await cookies()
  return jar.get(payingCookie(env().public.siteUrl).name)?.value || undefined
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

/** What parts one link's token from the next in the opened links' cookie. No token holds it. */
const BETWEEN_LINKS = "~"

/** The password links this browser opened, the one Reset is about last: empty for one that can't work. */
async function readOpenedLinks(): Promise<string[]> {
  const jar = await cookies()
  const value = jar.get(resetTokenCookie(env().public.siteUrl).name)?.value ?? ""
  return value.split(BETWEEN_LINKS)
}

/**
 * Makes Reset be about a password link that resetClaimsOf reads, or, with null, about one that can't
 * work. The cookie keeps its token, so the address bar, the history and any page's referrer never hold
 * it (ADR 0131). The links opened before stay beside it, since a form that another tab shows saves
 * through its own (ADR 0215). Only a Server Function or a route handler can.
 */
export async function writeResetToken(token: string | null): Promise<void> {
  const opened = await readOpenedLinks()
  // Nothing to change, and an answer that sets the cookie could drop a link another tab just opened.
  if (opened.at(-1) === (token ?? "")) return
  const earlier = opened.filter((link) => link !== "" && link !== token)
  const kept = token ? [...earlier, token].slice(-OPENED_LINKS) : [...earlier, ""]
  const { name, options } = resetTokenCookie(env().public.siteUrl)
  const jar = await cookies()
  jar.set(name, kept.join(BETWEEN_LINKS), options)
}

/** The token of the password link that Reset is about, or undefined for none. */
export async function readResetToken(): Promise<string | undefined> {
  return (await readOpenedLinks()).at(-1) || undefined
}

/**
 * A password link's mark: what its form and the cookie of the links Save is done with name it by. It
 * gives neither the token nor its email away.
 */
export const linkMark = (token: string) => createHash("sha256").update(token).digest("base64url")

/** The token of an opened password link by its form's mark, or null once this browser holds it no more. */
export async function findResetToken(mark: string): Promise<string | null> {
  return (await readOpenedLinks()).find((link) => linkMark(link) === mark) || null
}

/** How many links Save is done with are kept, the newest: more than a shopper opens in 15 minutes. */
const DONE_LINKS = 10

async function readDoneLinks(): Promise<string[]> {
  const jar = await cookies()
  const value = jar.get(doneLinksCookie(env().public.siteUrl).name)?.value ?? ""
  return value.split(".").filter(Boolean)
}

/**
 * Remembers that Save is done with a password link: it saved a password through it, or refused it. So
 * the form never comes back for that link, even while the backend can't say what became of it, and
 * also once the email's link has written its token again (ADR 0215). Only a Server Function can.
 */
export async function markLinkDone(token: string): Promise<void> {
  const { name, options } = doneLinksCookie(env().public.siteUrl)
  const done = new Set([...(await readDoneLinks()), linkMark(token)])
  const jar = await cookies()
  jar.set(name, [...done].slice(-DONE_LINKS).join("."), options)
}

/** Whether Save is done with a password link in this browser. */
export async function isLinkDone(token: string): Promise<boolean> {
  return (await readDoneLinks()).includes(linkMark(token))
}
