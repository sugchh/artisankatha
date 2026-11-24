/** One line of the bag: a variant of a piece, and how many of it. */
type BagLine = Readonly<{ variantId: string | null; quantity: number }>

/** The shopper's bag: the open cart's id and its lines. */
export type Bag = Readonly<{ id: string; lines: readonly BagLine[] }>

/** The part of a Store API cart that a bag is made from. */
type StoreCart = Readonly<{
  id: string
  items?: readonly { variant_id?: string | null; quantity: number }[] | null
}>

// A Medusa cart's id: "cart_" and 26 capital letters and digits.
const CART_ID = /^cart_[0-9A-Z]{26}$/

/** Whether a text from a cookie can be a cart's id. */
export function isCartId(text: string): boolean {
  return CART_ID.test(text)
}

/** The cart cookie for a site's address: its name, and the flags a browser keeps it under. */
export function cartCookie(siteUrl: string) {
  const https = new URL(siteUrl).protocol === "https:"
  return {
    name: https ? "__Host-ak_cart" : "ak_cart",
    options: {
      httpOnly: true,
      sameSite: "lax",
      secure: https,
      path: "/",
      maxAge: 30 * 24 * 60 * 60,
    },
  } as const
}

/** Turns a cart from the Store API into a bag. */
export function toBag(cart: StoreCart): Bag {
  const lines = (cart.items ?? []).map((item) => ({
    variantId: item.variant_id ?? null,
    quantity: item.quantity,
  }))
  return { id: cart.id, lines }
}

/** How many of one variant the bag holds. */
export function quantityIn(bag: Bag | null, variantId: string): number {
  const line = bag?.lines.find((candidate) => candidate.variantId === variantId)
  return line?.quantity ?? 0
}
