import { paise, type CatalogCardDTO, type CatalogProductDTO } from "@artisankatha/shared"

// The old store's test fixtures for the catalogue's answers, as far as the store reads them now:
// one product page answer with its photograph and variant, and one card, each complete and
// overridable, so a test names only what it is about. The place a piece comes from (slice 41) and
// its GST rate class (slice 35) join them with their slices.

type ProductDTO = CatalogProductDTO["product"]
type VariantDTO = CatalogProductDTO["variants"][number]
type ImageDTO = ProductDTO["images"][number]

export const productImage = (over: Partial<ImageDTO> = {}): ImageDTO => ({
  id: "img_1",
  url: "https://media.localhost/kantha-stole-1.webp",
  alt: "The stole laid flat, rows of red running stitch across undyed tussar",
  shot_type: "hero",
  is_actual_piece: true,
  licence: "Owner's own photograph",
  credit: null,
  requires_attribution: false,
  ...over,
})

export const variant = (over: Partial<VariantDTO> = {}): VariantDTO => ({
  id: "variant_1",
  title: "Standard",
  sku: "KANTHA-STL-001",
  price_paise: paise(519000),
  options: [{ title: "Variant", value: "Standard" }],
  availability: "in_stock",
  available_quantity: 1,
  ...over,
})

/** The store's Kantha, the piece's craft, as the product route names it. */
export const kantha = { handle: "kantha", name: "Kantha" }

export const product = (
  over: {
    product?: Partial<ProductDTO>
    variants?: VariantDTO[]
    facts?: Partial<CatalogProductDTO["facts"]>
  } & Partial<Pick<CatalogProductDTO, "craft" | "batch" | "similar">> = {}
): CatalogProductDTO => ({
  product: {
    handle: "kantha-stole",
    title: "Kantha stole in indigo",
    subtitle: null,
    description:
      "An indigo stole quilted with rows of running stitch. The border carries a line of birds.",
    type: { slug: "stole", value: "Stole" },
    category: { handle: "textiles", name: "Textiles" },
    images: [productImage()],
    ...over.product,
  },
  variants: over.variants ?? [variant()],
  facts: {
    craft_key: "kantha",
    whats_included: { items: [{ quantity: 1, item: "stole" }], excludes: [] },
    is_assorted: false,
    assorted_note: null,
    stock_nature: "one_of_a_kind",
    dispatch_days_min: 1,
    dispatch_days_max: 2,
    cod_eligible: true,
    returnable: true,
    making_method: null,
    loom_type: null,
    materials: ["textile"],
    specs: [
      { key: "length", value: "200", unit: "cm" },
      { key: "width", value: "70", unit: "cm" },
    ],
    care_text: null,
    ...over.facts,
  },
  craft: over.craft ?? kantha,
  batch: over.batch ?? null,
  similar: over.similar ?? [],
})

export const card = (over: Partial<CatalogCardDTO> = {}): CatalogCardDTO => ({
  id: "prod_01JKANTHASTOLE",
  handle: "kantha-stole",
  title: "Kantha stole in indigo",
  image: { url: "https://media.localhost/kantha-stole.webp", alt: "A kantha stole laid flat" },
  price_paise: paise(519000),
  stock_nature: "one_of_a_kind",
  is_assorted: false,
  availability: "in_stock",
  available_quantity: 1,
  arrived_on: null,
  updated_at: "2026-09-29T14:58:59.201Z",
  ...over,
})
