import { z } from "zod"

import { AVAILABILITY_STATES } from "../catalogue/availability"
import { WhatsIncludedV1 } from "../catalogue/details"
import { GST_RATE_CLASSES } from "../gst"
import {
  CATALOG_FACET_PHOTOS,
  CATALOG_FACET_VALUES_MAX,
  CATALOG_QUERY_MAX,
  CATALOG_SORTS,
  CATALOG_VALUE_MAX,
} from "../catalogue/listing"
import { isProductHandle } from "../slug"
import { LOOM_TYPES, SHOT_TYPES, STOCK_NATURES } from "../vocab/index"
import { isoDate } from "./days"
import { PaiseAmount } from "./paise"
import { repeatable } from "./query"

// The catalogue contract: what the storefront asks GET /store/catalog, what it gets back in one
// answer (ADR 0110), and what a piece's own page gets from GET /store/catalog/products/:handle
// (ADR 0114). The backend types its answer with these schemas, and the storefront
// parses the answer with the same ones, so the two apps can't drift apart. The old store's
// contract is larger: a post's pieces join this one with the lesson that builds them, as the facts
// table grows by lesson (ADR 0109). zod drops a key a schema doesn't name, so an answer with more
// keys still parses. No answer says how many of anything the store sold: the
// backend puts the crafts and item types in order by it, and only the order leaves the backend.

// A listing's numbers live in catalogue/listing.ts, which the browser can import without zod. The
// contract hands them on, as the old contract held them.
export {
  CATALOG_FACET_PHOTOS,
  CATALOG_PAGE_SIZE,
  CATALOG_QUERY_MAX,
  CATALOG_SORTS,
  type CatalogSort,
} from "../catalogue/listing"

/** A facet's values: 20 at most, each 100 characters at most. */
const facetValues = repeatable(CATALOG_FACET_VALUES_MAX, CATALOG_VALUE_MAX)

/** One handle in a query: a category's, an arrival batch's or a craft's, 100 characters at most. */
const handle = z.string().trim().min(1).max(CATALOG_VALUE_MAX)

/**
 * What a listing asks for. A part left out takes its default: no term, category, batch or craft is
 * the whole stall, no tick filters nothing, the newest come first, on the first page. The
 * storefront reads a shopper's address leniently and asks with a clean query, so the backend is
 * strict: an unknown order, a page below one, an empty term or value, a term over 120 characters, a
 * value over 100 or more than 20 values in one facet is refused with 400.
 */
export const CatalogQuery = z.object({
  /** A search's term: the listing holds only the pieces that hold every word of it. */
  q: z.string().trim().min(1).max(CATALOG_QUERY_MAX).optional(),
  /** A category's handle: the listing holds only the pieces in it. */
  category: handle.optional(),
  /** An arrival batch's handle: the listing holds only the pieces in it. */
  batch: handle.optional(),
  /**
   * A craft's handle: the listing holds only that craft's pieces, as the craft's own page does. It
   * is the listing's scope and no filter, so the facets list only what the craft's pieces hold. The
   * crafts ticked in Filters are `craft`.
   */
  in_craft: handle.optional(),
  /** Craft handles. Ticks in one facet widen the listing. */
  craft: facetValues,
  /** Item type keys. */
  type: facetValues,
  /** Price band keys (`PRICE_BANDS`). */
  price: facetValues,
  sort: z.enum(CATALOG_SORTS).default("newest"),
  page: z.coerce.number().int().min(1).default(1),
})

/** What a listing asks for, every default filled in: what the backend's resolver reads. */
export type CatalogQueryInput = z.output<typeof CatalogQuery>

/** A piece's handle as an address spells it: `isProductHandle`'s rule, as a schema. */
export const ProductHandle = z
  .string()
  .refine(isProductHandle, "a lower-case hyphenated handle of 100 characters at most")

/**
 * A facet's value with its count under the other facets' filters. A value the listing holds that
 * those filters leave without a piece comes back at zero, so the panel draws it disabled and
 * doesn't drop it (ADR 0062).
 */
const CatalogFacetValue = z.object({
  /** The value in an address. */
  key: z.string(),
  label: z.string(),
  count: z.int().nonnegative(),
})
export type CatalogFacetValueDTO = z.infer<typeof CatalogFacetValue>

/** A piece's first photograph as a card shows it: its address and its words for a screen reader. */
const CatalogImage = z.object({ url: z.string(), alt: z.string() })
export type CatalogImageDTO = z.infer<typeof CatalogImage>

/**
 * A craft's value with the first photographs of the pieces it counts, the newest first, each piece
 * once, so a tile draws from the answer it already has. Empty when none of them has a photograph.
 */
const CatalogPhotoFacetValue = CatalogFacetValue.extend({
  images: z.array(CatalogImage).max(CATALOG_FACET_PHOTOS),
})
export type CatalogPhotoFacetValueDTO = z.infer<typeof CatalogPhotoFacetValue>

/**
 * An item type's value, with its photographs and its plural in lower case, "diaries", for a listing
 * that counts one type. The plural is null until the operator writes one.
 */
const CatalogTypeFacetValue = CatalogPhotoFacetValue.extend({ plural: z.string().nullable() })
export type CatalogTypeFacetValueDTO = z.infer<typeof CatalogTypeFacetValue>

/** A piece's craft as an answer names it. The rest of a craft is in the registry (vocab/crafts). */
const PieceCraft = z.object({ handle: z.string(), name: z.string() })

/**
 * One card: what a listing draws of a piece, and the facts the store reads off it. Its stock is
 * the stock when the backend read it: a listing is cached, and a piece's own page reads the stock
 * again at each request.
 */
export const CatalogCard = z.object({
  /** The product's id in Medusa. */
  id: z.string(),
  handle: z.string(),
  title: z.string(),
  craft: PieceCraft,
  /** The district the piece comes from, which the card names after its craft. */
  district: z.string(),
  image: CatalogImage.nullable(),
  /** The lowest price of the piece's variants, with tax. */
  price_paise: PaiseAmount,
  stock_nature: z.enum(STOCK_NATURES),
  /** Whether the shopper gets one of the designs photographed, chosen by the stall. */
  is_assorted: z.boolean(),
  availability: z.enum(AVAILABILITY_STATES),
  /**
   * How many the stall can sell now. Null when Medusa doesn't count the piece's stock, as the
   * storefront's stock line reads such a piece (ADR 0077): it can be sold, with no count shown.
   */
  available_quantity: z.int().nonnegative().nullable(),
  /** The day the piece's arrival batch arrived, or null when it is in none. */
  arrived_on: isoDate.nullable(),
  /** When the piece last changed: the later of the product's save and its facts' save. */
  updated_at: z.iso.datetime(),
})
export type CatalogCardDTO = z.infer<typeof CatalogCard>

/** An arrival batch: its handle and title, the day it arrived, the operator's note, its count. */
const CatalogBatch = z.object({
  handle: z.string(),
  title: z.string(),
  arrived_on: isoDate,
  note: z.string().nullable(),
  /** How many shown pieces it holds, a sold one included. */
  count: z.int().nonnegative(),
})
export type CatalogBatchDTO = z.infer<typeof CatalogBatch>

/** A piece's arrival batch, as its page and the copy of the catalogue keep it: no count. */
const PieceBatch = CatalogBatch.omit({ count: true })

/** One page of a listing: its cards, its counts, its facets, the batches, and what it applied. */
export const CatalogResult = z.object({
  cards: z.array(CatalogCard),
  /** How many pieces match in all, on every page. */
  total: z.int().nonnegative(),
  page: z.int().min(1),
  page_size: z.int().min(1),
  page_count: z.int().nonnegative(),
  /**
   * The crafts and the item types come most sold first, then the one with the most pieces for sale
   * in the whole stall, then by name: one order in every listing, whatever its scope and filters.
   * The price bands come in price order, with no photographs.
   */
  facets: z.object({
    craft: z.array(CatalogPhotoFacetValue),
    type: z.array(CatalogTypeFacetValue),
    price: z.array(CatalogFacetValue),
  }),
  /** Every arrival batch with a shown piece, the newest first, whatever the listing's scope. */
  batches: z.array(CatalogBatch),
  applied: z.object({
    q: z.string().nullable(),
    category: z.string().nullable(),
    batch: z.string().nullable(),
    in_craft: z.string().nullable(),
    craft: z.array(z.string()),
    type: z.array(z.string()),
    price: z.array(z.string()),
    sort: z.enum(CATALOG_SORTS),
  }),
  /**
   * The name of the craft a search with no piece probably meant: "Kantha" for "kanta". Null when
   * the search found a piece or is close to no craft, and for a listing that is no search.
   */
  did_you_mean: z.string().nullable(),
})
export type CatalogResultDTO = z.infer<typeof CatalogResult>

/** A piece's photograph on its own page, with its note: what it shows and whose it is. */
const CatalogProductImage = z.object({
  id: z.string(),
  url: z.string(),
  alt: z.string(),
  shot_type: z.enum(SHOT_TYPES),
  is_actual_piece: z.boolean(),
  licence: z.string().nullable(),
  credit: z.string().nullable(),
  /** Whether the credit shows as the photograph's caption: the note's own flag, never a guess from the licence. */
  requires_attribution: z.boolean(),
})

/**
 * A piece's own page: the piece with its photographs in Admin's order, each variant with its price
 * and its stock when the backend read it, the facts a shopper reads, the craft, its arrival batch,
 * and the similar pieces. Only a piece the publish gate shows has one: a handle that is
 * unpublished, hidden by the gate or unknown answers 404 alike, so nothing tells a hidden piece
 * from a missing one.
 */
export const CatalogProductResponse = z.object({
  product: z.object({
    handle: z.string(),
    title: z.string(),
    subtitle: z.string().nullable(),
    description: z.string().nullable(),
    type: z.object({ slug: z.string(), value: z.string() }),
    /** The piece's first public category, in Admin's order, for the trail back to the shop. */
    category: z.object({ handle: z.string(), name: z.string() }).nullable(),
    /** In the gallery's order: by what each shows, the hero first, then by Admin's rank. */
    images: z.array(CatalogProductImage),
  }),
  variants: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      sku: z.string().nullable(),
      price_paise: PaiseAmount,
      options: z.array(z.object({ title: z.string(), value: z.string() })),
      availability: z.enum(AVAILABILITY_STATES),
      /** As a card's: null when Medusa doesn't count the variant's stock (ADR 0077). */
      available_quantity: z.int().nonnegative().nullable(),
    })
  ),
  facts: z.object({
    craft_key: z.string(),
    /** Where the piece comes from: "Nanoor, Birbhum, West Bengal", its cluster only if known. */
    state_code: z.string(),
    state_name: z.string(),
    district: z.string(),
    cluster: z.string().nullable(),
    whats_included: WhatsIncludedV1,
    is_assorted: z.boolean(),
    assorted_note: z.string().nullable(),
    /** What the stock nature behaves as. */
    stock_nature: z.enum(STOCK_NATURES),
    /** The words of a stock nature of the store's own, or null for a built-in one. */
    stock_nature_words: z.string().nullable(),
    dispatch_days_min: z.int().nullable(),
    dispatch_days_max: z.int().nullable(),
    cod_eligible: z.boolean(),
    returnable: z.boolean(),
    /** In words, as the page writes it. Null when none is stated, or only "other". */
    making_method: z.string().nullable(),
    loom_type: z.enum(LOOM_TYPES).nullable(),
    /** In words that read inside a sentence: "sabai grass". */
    materials: z.array(z.string()),
    specs: z.array(z.object({ term: z.string(), value: z.string(), unit: z.string().optional() })),
    care_text: z.string().nullable(),
    gst_rate_class: z.enum(GST_RATE_CLASSES),
  }),
  craft: PieceCraft,
  batch: PieceBatch.nullable(),
  similar: z.array(CatalogCard),
})
export type CatalogProductDTO = z.infer<typeof CatalogProductResponse>

/**
 * A shown piece as the backend's copy of the catalogue keeps it (ADR 0110, ADR 0114): its card,
 * what a listing scopes, searches, filters and sorts it by, its arrival batch, and its own page's
 * parts. The
 * backend checks the copy against this schema when it reads it back from Redis, so a copy an older
 * backend wrote is loaded afresh.
 */
export const CatalogShownPiece = z.object({
  card: CatalogCard,
  /** When Medusa saved the piece, ISO 8601 to the millisecond, so it sorts as text. */
  created_at: z.string(),
  /** The piece's item type: its name made into a key, its name, and its plural if it has one. */
  type: CatalogTypeFacetValue.pick({ key: true, label: true, plural: true }).nullable(),
  /** The handles of the piece's public categories, in Admin's order. */
  categories: z.array(z.string()).readonly(),
  batch: CatalogProductResponse.shape.batch,
  /** Every word a search finds the piece by, folded, in one text (the backend's `searchTextOf`). */
  search_text: z.string(),
  product: CatalogProductResponse.shape.product,
  variants: CatalogProductResponse.shape.variants,
  facts: CatalogProductResponse.shape.facts,
})
export type CatalogShownPieceDTO = z.infer<typeof CatalogShownPiece>

/**
 * How many pieces the store sold lately, of each craft and each item type by its key. The backend
 * sorts the facets by it, and no answer holds it.
 */
const CatalogSold = z.object({
  craft: z.record(z.string(), z.int().nonnegative()),
  type: z.record(z.string(), z.int().nonnegative()),
})
export type CatalogSoldDTO = z.infer<typeof CatalogSold>

/**
 * The backend's copy of the catalogue: the shown pieces, what sold lately, and when it saved them,
 * in milliseconds.
 */
export const CatalogCopy = z.object({
  saved_at: z.number(),
  pieces: z.array(CatalogShownPiece),
  sold: CatalogSold,
})
export type CatalogCopyDTO = z.infer<typeof CatalogCopy>
