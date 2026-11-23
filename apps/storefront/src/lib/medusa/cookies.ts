import { cookies } from "next/headers"

import { cartCookie, isCartId } from "@/lib/bag"
import { setting } from "@/lib/medusa/sdk"

/** The open cart's id from the shopper's cookie, or null when the cookie holds no cart id. */
export async function readCartId(): Promise<string | null> {
  const { name } = cartCookie(setting("SITE_URL"))
  const id = (await cookies()).get(name)?.value
  return id && isCartId(id) ? id : null
}

/** Sets the cart cookie. Only a Server Function or a route handler can set a cookie. */
export async function writeCartId(id: string): Promise<void> {
  const { name, options } = cartCookie(setting("SITE_URL"))
  const jar = await cookies()
  jar.set(name, id, options)
}
