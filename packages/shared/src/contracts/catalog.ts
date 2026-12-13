import { z } from "zod"

import { AVAILABILITY_STATES } from "../catalogue/availability"
import { CATALOG_FACET_VALUES_MAX, CATALOG_SORTS, CATALOG_VALUE_MAX } from "../catalogue/listing"
import { isProductHandle } from "../slug"
import { STOCK_NATURES } from "../vocab/index"
import { PaiseAmount } from "./paise"
import { repeatable } from "./query"

// The catalogue contract: what the storefront asks GET /store/catalog, and what it gets back in
// one answer (ADR 0110). The backend types its answer with these schemas, and the storefront
// parses the answer with the same ones, so the two apps can't drift apart. The old store's
// contract is larger: its search, crafts, arrival batches, a craft page's sold pieces and a post's
// pieces join this one with the lessons that build them, as the facts table grows by lesson
// (ADR 0109). zod drops a key a schema doesn't name, so an answer with more keys still parses.

// A listing's numbers live in catalogue/listing.ts, which the browser can import without zod. The
// contract hands them on, as the old contract held them.
export {
  CATALOG_PAGE_SIZE,
  CATALOG_QUERY_MAX,
  CATALOG_SORTS,
  type CatalogSort,
} from "../catalogue/listing"

/** A facet's values: 20 at most, each 100 characters at most. */
const facetValues = repeatable(CATALOG_FACET_VALUES_MAX, CATALOG_VALUE_MAX)

/**
 * What a listing asks for. A part left out takes its default: no category is the whole stall, no
 * item type or price band filters nothing, the newest come first, on the first page. The
 * storefront reads a shopper's address leniently and asks with a clean query, so the backend is
 * strict: an unknown order, a page below one, an empty value, a value over 100 characters or more
 * than 20 values in one facet is refused with 400.
 */
export const CatalogQuery = z.object({
  /** A category's handle: the listing holds only the pieces in it. */
  category: z.string().trim().min(1).max(CATALOG_VALUE_MAX).optional(),
  /** Item type keys. Ticks in one facet widen the listing. */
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
  image: CatalogImage.nullable(),
  /** The lowest price of the piece's variants, with tax. */
  price_paise: PaiseAmount,
  stock_nature: z.enum(STOCK_NATURES),
  availability: z.enum(AVAILABILITY_STATES),
  /**
   * How many the stall can sell now. Null when Medusa doesn't count the piece's stock, as the
   * storefront's stock line reads such a piece (ADR 0077): it can be sold, with no count shown.
   */
  available_quantity: z.int().nonnegative().nullable(),
  /** When the piece last changed: the later of the product's save and its facts' save. */
  updated_at: z.iso.datetime(),
})
export type CatalogCardDTO = z.infer<typeof CatalogCard>

/** One page of a listing: its cards, its counts, its facets and what it applied. */
export const CatalogResult = z.object({
  cards: z.array(CatalogCard),
  /** How many pieces match in all, on every page. */
  total: z.int().nonnegative(),
  page: z.int().min(1),
  page_size: z.int().min(1),
  page_count: z.int().nonnegative(),
  facets: z.object({
    type: z.array(CatalogFacetValue),
    price: z.array(CatalogFacetValue),
  }),
  applied: z.object({
    category: z.string().nullable(),
    type: z.array(z.string()),
    price: z.array(z.string()),
    sort: z.enum(CATALOG_SORTS),
  }),
})
export type CatalogResultDTO = z.infer<typeof CatalogResult>
