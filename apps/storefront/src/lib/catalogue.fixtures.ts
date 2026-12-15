import {
  craftByHandle,
  paise,
  type CatalogBatchDTO,
  type CatalogCardDTO,
  type CatalogImageDTO,
  type CatalogPhotoFacetValueDTO,
  type CatalogProductDTO,
  type CatalogResultDTO,
  type CatalogTypeFacetValueDTO,
} from "@artisankatha/shared"

import type { Listing } from "@/lib/catalogue"
import type { Piece } from "@/lib/piece"

// The old store's test fixtures for the catalogue's answers, as far as the store reads them now:
// one product page answer with its photograph and variant, one card, one arrival batch, and one page
// of a listing, each complete and overridable, so a test names only what it is about. The store's
// own follow them: a photograph, a craft and an item type of a listing's facets, and a listing as a
// page reads it.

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
    state_code: "in-wb",
    state_name: "West Bengal",
    district: "Birbhum",
    cluster: null,
    whats_included: { items: [{ quantity: 1, item: "stole" }], excludes: [] },
    is_assorted: false,
    assorted_note: null,
    stock_nature: "one_of_a_kind",
    stock_nature_words: null,
    dispatch_days_min: 1,
    dispatch_days_max: 2,
    cod_eligible: true,
    returnable: true,
    making_method: null,
    loom_type: null,
    materials: ["textile"],
    specs: [
      { term: "Length", value: "200", unit: "cm" },
      { term: "Width", value: "70", unit: "cm" },
    ],
    care_text: null,
    gst_rate_class: "apparel_threshold",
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
  craft: kantha,
  district: "Birbhum",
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

export const batch = (over: Partial<CatalogBatchDTO> = {}): CatalogBatchDTO => ({
  handle: "arrived-kantha",
  title: "Kantha",
  arrived_on: "2026-09-25",
  note: null,
  count: 24,
  ...over,
})

export const catalogue = (over: Partial<CatalogResultDTO> = {}): CatalogResultDTO => ({
  cards: [],
  total: 0,
  page: 1,
  page_size: 24,
  page_count: 0,
  facets: { craft: [], type: [], price: [] },
  batches: [],
  applied: {
    q: null,
    category: null,
    batch: null,
    in_craft: null,
    craft: [],
    type: [],
    price: [],
    sort: "newest",
  },
  did_you_mean: null,
  ...over,
})

/** A photograph by its file's name, whose alt is that name too. */
export const photo = (name: string): CatalogImageDTO => ({
  url: `https://media.localhost/${name}.webp`,
  alt: name,
})

/** A craft of a listing's facets: its name from the registry, and one photograph of its own. */
export const craftValue = (
  handle: string,
  count: number,
  over: Partial<CatalogPhotoFacetValueDTO> = {}
): CatalogPhotoFacetValueDTO => ({
  key: handle,
  label: craftByHandle(handle)?.name ?? handle,
  count,
  images: [photo(handle)],
  ...over,
})

/** An item type of a listing's facets, "Spectacle case", with no photograph and no plural. */
export const typeValue = (
  label: string,
  count: number,
  over: Partial<CatalogTypeFacetValueDTO> = {}
): CatalogTypeFacetValueDTO => ({
  key: label.toLowerCase().replaceAll(" ", "-"),
  label,
  count,
  images: [],
  plural: null,
  ...over,
})

/** A listing as readCatalog answers it: these cards, and every one of them unless `total` says more. */
export const listing = (cards: readonly Piece[] = [], over: Partial<Listing> = {}): Listing => ({
  cards,
  total: cards.length,
  page: 1,
  page_size: 24,
  page_count: Math.ceil((over.total ?? cards.length) / 24),
  facets: { craft: [], type: [], price: [] },
  batches: [],
  did_you_mean: null,
  ...over,
})
