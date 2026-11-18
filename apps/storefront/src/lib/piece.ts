import { toPaise, type Paise } from "@artisankatha/shared"

/** What a page shows for one piece. */
export type Piece = Readonly<{ handle: string; title: string; price: Paise }>

/** The part of a Store API product that a piece is made from. */
type StoreProduct = Readonly<{
  handle: string
  title: string
  variants?: readonly { calculated_price?: { calculated_amount?: number | null } | null }[] | null
}>

/** Turns a product from the Store API into a piece, or null when it has no price. */
export function toPiece(product: StoreProduct): Piece | null {
  const rupees = product.variants?.[0]?.calculated_price?.calculated_amount
  if (rupees == null) return null
  return { handle: product.handle, title: product.title, price: toPaise(rupees) }
}
