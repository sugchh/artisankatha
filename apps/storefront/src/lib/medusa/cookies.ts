import { cookies } from "next/headers"
import { z } from "zod"

import { isToken, sessionCookie } from "@/lib/account"
import { cartCookie, isCartId } from "@/lib/bag"
import { env } from "@/lib/env"
import { typedEmailCookie } from "@/lib/password-form"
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

/** Forgets the cart: drops the cart cookie. The cart itself stays at Medusa. */
export async function clearCartId(): Promise<void> {
  const { name, options } = cartCookie(env().public.siteUrl)
  const jar = await cookies()
  jar.set(name, "", { ...options, maxAge: 0 })
}

/**
 * Sign out: drops the session cookie, the cart cookie and what Register and Sign in kept, so the
 * next person on a shared phone finds none of them. Only a Server Function can.
 */
export async function clearSession(): Promise<void> {
  const site = env().public.siteUrl
  const jar = await cookies()
  for (const { name, options } of [
    sessionCookie(site),
    cartCookie(site),
    registrationCookie(site),
    typedEmailCookie(site),
  ]) {
    // Empty, for 0 seconds, under the same name and flags. The browser then drops its own.
    jar.set(name, "", { ...options, maxAge: 0 })
  }
}

/** What Register keeps of a posted form: the names and email as typed, and the page to return to. */
const Registration = z.object({
  first_name: z.string(),
  last_name: z.string(),
  email: z.string(),
  next: z.string(),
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
  const { name, options } = registrationCookie(env().public.siteUrl)
  const jar = await cookies()
  jar.set(name, "", { ...options, maxAge: 0 })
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
  const { name, options } = typedEmailCookie(env().public.siteUrl)
  const jar = await cookies()
  jar.set(name, "", { ...options, maxAge: 0 })
}
