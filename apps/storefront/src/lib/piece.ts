import { toPaise, type Paise } from "@artisankatha/shared"

/** What a page shows for one piece. `photo` is the address of its first photograph, or null. */
export type Piece = Readonly<{ handle: string; title: string; price: Paise; photo: string | null }>

/** A piece on its own page: what a card shows, its description or null, and the variant a bag holds. */
export type PieceDetail = Piece & Readonly<{ description: string | null; variantId: string }>

/** The part of a Store API product that a piece is made from. */
type StoreProduct = Readonly<{
  handle: string
  title: string
  description?: string | null
  images?: readonly { url: string }[] | null
  variants?:
    | readonly { id?: string; calculated_price?: { calculated_amount?: number | null } | null }[]
    | null
}>

// Lower-case letters and digits, in words joined by single hyphens: "dhokra-horse".
const HANDLE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** Whether a text from an address can be a piece's handle. */
export function isHandle(text: string): boolean {
  return HANDLE.test(text)
}

/** Turns a product from the Store API into a piece, or null when it has no price. */
export function toPiece(product: StoreProduct): Piece | null {
  const rupees = product.variants?.[0]?.calculated_price?.calculated_amount
  if (rupees == null) return null
  const photo = product.images?.[0]?.url ?? null
  return { handle: product.handle, title: product.title, price: toPaise(rupees), photo }
}

/** Turns a product into a piece for its own page, or null when it has no price or no variant. */
export function toPieceDetail(product: StoreProduct): PieceDetail | null {
  const piece = toPiece(product)
  const variantId = product.variants?.[0]?.id
  if (!piece || !variantId) return null
  return { ...piece, description: product.description || null, variantId }
}
