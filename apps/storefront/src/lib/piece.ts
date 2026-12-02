import { toPaise, type Paise } from "@artisankatha/shared"
import { z } from "zod"

/** What a page shows for one piece. `photo` is the address of its first photograph, or null. */
export type Piece = Readonly<{ handle: string; title: string; price: Paise; photo: string | null }>

/** A piece as the stall holds it: what a card shows, and the handle of each category it is in. */
export type StallPiece = Piece & Readonly<{ categories: readonly string[] }>

/** A piece on its own page: what a card shows, its description or null, and the variant a bag holds. */
export type PieceDetail = Piece & Readonly<{ description: string | null; variantId: string }>

/** The part of a Store API product that a piece is made from. A read drops every other field. */
export const StoreProduct = z.object({
  handle: z.string(),
  title: z.string(),
  description: z.string().nullish(),
  images: z.array(z.object({ url: z.string(), rank: z.number().nullish() })).nullish(),
  categories: z.array(z.object({ handle: z.string() })).nullish(),
  variants: z
    .array(
      z.object({
        id: z.string().optional(),
        calculated_price: z.object({ calculated_amount: z.number().nullish() }).nullish(),
      })
    )
    .nullish(),
})

type StoreProduct = z.infer<typeof StoreProduct>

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
  return {
    handle: product.handle,
    title: product.title,
    price: toPaise(rupees),
    photo: firstPhoto(product.images),
  }
}

/** Turns a product into a piece of the stall, or null when it has no price. */
export function toStallPiece(product: StoreProduct): StallPiece | null {
  const piece = toPiece(product)
  if (!piece) return null
  return { ...piece, categories: (product.categories ?? []).map((category) => category.handle) }
}

/**
 * The address of the photograph the operator put first in Admin: the lowest rank. Medusa 2.22.7
 * answers in that order, but its API reference doesn't promise it, so the store sorts anyway.
 */
function firstPhoto(images: StoreProduct["images"]): string | null {
  const [first] = (images ?? []).toSorted((a, b) => (a.rank ?? 0) - (b.rank ?? 0))
  return first?.url ?? null
}

/** Turns a product into a piece for its own page, or null when it has no price or no variant. */
export function toPieceDetail(product: StoreProduct): PieceDetail | null {
  const piece = toPiece(product)
  const variantId = product.variants?.[0]?.id
  if (!piece || !variantId) return null
  return { ...piece, description: product.description || null, variantId }
}
