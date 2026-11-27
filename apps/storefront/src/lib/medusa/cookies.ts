import { cookies } from "next/headers"
import { isToken, sessionCookie } from "@/lib/account"
import { cartCookie, isCartId } from "@/lib/bag"
import { env } from "@/lib/env"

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

/** Sign out: drops the session cookie and the cart cookie. Only a Server Function can. */
export async function clearSession(): Promise<void> {
  const site = env().public.siteUrl
  const jar = await cookies()
  for (const { name, options } of [sessionCookie(site), cartCookie(site)]) {
    // Empty, for 0 seconds, under the same name and flags. The browser then drops its own.
    jar.set(name, "", { ...options, maxAge: 0 })
  }
}
