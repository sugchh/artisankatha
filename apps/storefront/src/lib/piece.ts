import { toPaise, type Paise } from "@artisankatha/shared"

/** What a page shows for one piece. `photo` is the address of its first photograph, or null. */
export type Piece = Readonly<{ handle: string; title: string; price: Paise; photo: string | null }>

/** The part of a Store API product that a piece is made from. */
type StoreProduct = Readonly<{
  handle: string
  title: string
  images?: readonly { url: string }[] | null
  variants?: readonly { calculated_price?: { calculated_amount?: number | null } | null }[] | null
}>

/** Turns a product from the Store API into a piece, or null when it has no price. */
export function toPiece(product: StoreProduct): Piece | null {
  const rupees = product.variants?.[0]?.calculated_price?.calculated_amount
  if (rupees == null) return null
  const photo = product.images?.[0]?.url ?? null
  return { handle: product.handle, title: product.title, price: toPaise(rupees), photo }
}
