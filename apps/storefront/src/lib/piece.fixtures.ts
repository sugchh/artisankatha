import { paise } from "@artisankatha/shared"

import type { PieceDetail } from "@/lib/piece"

/**
 * A piece as its own page reads it, for tests: the old store's kantha stole, with one photograph
 * and one variant. Pass what a case needs to differ. Its `photo` is always the first of its
 * `photos`, as a piece read from Medusa has it.
 */
export function pieceDetail(over: Omit<Partial<PieceDetail>, "photo"> = {}): PieceDetail {
  const photos = over.photos ?? ["https://media.localhost/kantha-stole-1.webp"]
  return {
    handle: "kantha-stole",
    title: "Kantha stole in indigo",
    price: paise(519_000),
    categories: ["textiles"],
    description:
      "An indigo stole quilted with rows of running stitch. The border carries a line of birds.",
    variantId: "variant_kantha_stole",
    ...over,
    photos,
    photo: photos[0] ?? null,
  }
}
