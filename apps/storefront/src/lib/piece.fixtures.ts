import type { PieceDetail } from "@/lib/piece"

/**
 * A piece as the bag and a page's metadata read it, for tests: the old store's kantha stole, a
 * small batch with one photograph and one variant. Pass what a case needs to differ.
 */
export function pieceDetail(over: Partial<PieceDetail> = {}): PieceDetail {
  return {
    handle: "kantha-stole",
    title: "Kantha stole in indigo",
    craftLine: "Kantha, Birbhum",
    about: "Kantha, Birbhum. One stole.",
    photo: {
      url: "https://media.localhost/kantha-stole-1.webp",
      alt: "The stole laid flat, rows of red running stitch across undyed tussar",
    },
    description:
      "An indigo stole quilted with rows of running stitch. The border carries a line of birds.",
    variants: [{ id: "variant_kantha_stole", options: [{ title: "Variant", value: "Standard" }] }],
    facts: {
      stock_nature: "small_batch",
      dispatch_days_min: 1,
      dispatch_days_max: 2,
      cod_eligible: true,
      returnable: true,
    },
    ...over,
  }
}
