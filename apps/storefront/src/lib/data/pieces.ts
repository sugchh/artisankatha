import {
  CACHE_TAGS,
  CATALOG_FACET_VALUES_MAX,
  CATALOG_VALUE_MAX,
  CatalogResult,
  type AvailabilityState,
  type CatalogResultDTO,
} from "@artisankatha/shared"
import { cacheLife, cacheTag } from "next/cache"
import { connection } from "next/server"
import { z } from "zod"

import { similarTo, toListing, type Listing, type ListingQuery } from "@/lib/catalogue"
import { readShownCategories } from "@/lib/data/category"
import { readStore, storePath } from "@/lib/medusa/request"
import {
  availableOf,
  isHandle,
  StoreProduct,
  StoreStock,
  toPieceDetail,
  toStallPiece,
  type Available,
  type Piece,
  type PieceDetail,
  type StallPiece,
} from "@/lib/piece"
import { reportFailure } from "@/lib/report"

// Every read here is kept in Next.js's cache for an hour, one entry for each argument, and shared
// by every shopper (ADR 0050). POST /api/revalidate drops an entry sooner by its tag. A read takes
// no cookie and no token, so no shopper's data can reach an entry.
//
// readAvailable and readStock are the exceptions. They are never cached, since they ask for the
// stock at each request. They take no cookie either: the stock is the same for every visitor.

/** What the Store API's region list answers, as far as the store reads it. */
const RegionList = z.object({ regions: z.array(z.object({ id: z.string() })) })

/** What the Store API's product list answers for one piece, as far as the store reads it. */
const ProductList = z.object({ products: z.array(StoreProduct) })

/** What the Store API's product list answers for one piece's stock, as far as the store reads it. */
const StockList = z.object({
  products: z.array(z.object({ variants: z.array(StoreStock).nullish() })),
})

/** What the Store API's variant list answers for a bag's stock, as far as the store reads it. */
const VariantList = z.object({ variants: z.array(StoreStock) })

/** What the Store API's product list answers for the stall: each piece with when it was saved. */
const StallList = z.object({
  products: z.array(StoreProduct.extend({ created_at: z.string() })),
  count: z.number(),
})

/** The most pieces one read of the stall takes. */
const STALL_MAX = 500

/** The id of the store's one region. It sets the currency of every price. */
export async function regionId(): Promise<string> {
  "use cache"
  cacheLife("hours")
  cacheTag(CACHE_TAGS.settings)
  const { regions } = await readStore(RegionList, storePath`/store/regions`, { fields: "id" })
  const region = regions[0]
  if (!region) {
    throw new Error("The backend has no region. Run setup-store.ts in apps/backend.")
  }
  return region.id
}

/**
 * A listing's query as the catalogue route reads it, with its defaults left out: no empty filter,
 * no `sort=newest`, no `page=1`. The query is the cache entry's key, so the shop's first page has
 * one entry however a page asks for it. A facet keeps its first 20 values and drops a value longer
 * than 100 characters, which no listing offers, so the route's limits never refuse a mangled
 * address (ADR 0110). Values keep the order they come in: the listing's address puts them in its
 * boxes' order.
 */
function routeQuery({ category, type = [], price = [], sort, page }: ListingQuery): ListingQuery {
  const kept = (values: readonly string[]) =>
    values.filter((value) => value.length <= CATALOG_VALUE_MAX).slice(0, CATALOG_FACET_VALUES_MAX)
  return {
    ...(category === undefined ? {} : { category }),
    ...(kept(type).length === 0 ? {} : { type: kept(type) }),
    ...(kept(price).length === 0 ? {} : { price: kept(price) }),
    ...(sort === undefined || sort === "newest" ? {} : { sort }),
    ...(page === undefined || page === 1 ? {} : { page }),
  }
}

/**
 * One page of a listing, from GET /store/catalog. It waits for a request first, so `next build`
 * never asks Medusa. The backend sorts, filters, counts and pages the stall (ADR 0110); a listing
 * the cache hasn't seen costs it a filter over the pieces it keeps, not a read of Postgres.
 */
export async function readCatalog(query: ListingQuery = {}): Promise<Listing> {
  await connection()
  return toListing(await catalogPage(routeQuery(query)))
}

/** The catalogue route's answer for one query, kept for an hour under the catalogue's tag. */
async function catalogPage(query: ListingQuery): Promise<CatalogResultDTO> {
  "use cache"
  cacheLife("hours")
  cacheTag(CACHE_TAGS.catalog)
  return readStore(CatalogResult, storePath`/store/catalog`, query)
}

/**
 * The shop's newest pieces, for a row under a page that isn't about them: the not-found page's
 * and the empty bag's. They come from the shop's first page, its own cache entry. A read that
 * fails is reported and leaves the row out, so the page still answers when Medusa doesn't. The
 * wait for the request comes before the catch: a build's prerender stops there, and that is no
 * failure.
 */
export async function readNewest(count: number): Promise<Piece[]> {
  await connection()
  try {
    return (await readCatalog()).cards.slice(0, count)
  } catch (error) {
    reportFailure("newest_pieces_unavailable", error)
    return []
  }
}

/** A piece the shop lists, as the sitemap reads it: its handle and its stock's state. */
export type ListedPiece = Readonly<{ handle: string; availability: AvailabilityState }>

/**
 * Every piece the shop lists, newest first, for the sitemap. It walks the shop's pages, the first
 * and then the rest together, asked as the shop asks them, so each page is the cache entry the
 * shop fills. A listing never holds a sold piece, so the sitemap leaves one out. Tens of pieces are
 * a few pages.
 */
export async function readListedPieces(): Promise<ListedPiece[]> {
  await connection()
  const first = await catalogPage({})
  const rest = await Promise.all(
    Array.from({ length: Math.max(0, first.page_count - 1) }, (_, index) =>
      catalogPage({ page: index + 2 })
    )
  )
  return [first, ...rest].flatMap(({ cards }) =>
    cards.map(({ handle, availability }) => ({ handle, availability }))
  )
}

/**
 * The pieces a piece's page offers as similar. They are worked out from the cached stall and the
 * cached categories, so they cost no read of their own, and the page asks for them beside the
 * piece itself. A handle of the wrong shape costs nothing. A read that fails is reported and
 * leaves the row out, so "Similar pieces" never takes a piece's page down with it.
 */
export async function readSimilar(handle: string): Promise<Piece[]> {
  if (!isHandle(handle)) return []
  await connection()
  try {
    const [pieces, shown] = await Promise.all([stall(), readShownCategories()])
    return similarTo(handle, pieces, shown)
  } catch (error) {
    reportFailure("similar_pieces_unavailable", error)
    return []
  }
}

/**
 * Every piece in the stall, newest first: by the moment Medusa saved it, then by its handle, so
 * pieces saved in the same moment keep one order. Each piece comes with the handles of its
 * categories, so "Similar pieces" needs no read of its own. Only "Similar pieces" reads the stall
 * since lesson 103: it moves to the catalogue's product route with slice 32, and this read goes
 * then. Medusa's own order matters only past STALL_MAX pieces, where it picks the newest; the read
 * then logs a line.
 */
async function stall(): Promise<StallPiece[]> {
  "use cache"
  cacheLife("hours")
  cacheTag(CACHE_TAGS.catalog)
  const { products, count } = await readStore(StallList, storePath`/store/products`, {
    region_id: await regionId(),
    // Medusa 2.22.7 answers a piece's categories only when asked for the whole relation: it
    // drops "categories.handle" from the answer and says nothing.
    fields: "handle,title,created_at,images.url,images.rank,*categories,*variants.calculated_price",
    order: "-created_at",
    limit: STALL_MAX,
  })
  if (count > products.length) console.error("stall_larger_than_one_read", { count })
  return products
    .toSorted(
      (a, b) => b.created_at.localeCompare(a.created_at) || a.handle.localeCompare(b.handle)
    )
    .map(toStallPiece)
    .filter((piece) => piece !== null)
}

/**
 * One piece by its handle, or null when the stall has no such piece. A handle of the wrong shape
 * costs no read. A piece's page asks twice, for its title and for itself, and both take the one
 * entry: a cold page reads Medusa once.
 */
export async function readPiece(handle: string): Promise<PieceDetail | null> {
  if (!isHandle(handle)) return null
  await connection()
  return pieceByHandle(handle)
}

async function pieceByHandle(handle: string): Promise<PieceDetail | null> {
  "use cache"
  cacheLife("hours")
  cacheTag(CACHE_TAGS.catalog)
  const { products } = await readStore(ProductList, storePath`/store/products`, {
    handle,
    region_id: await regionId(),
    // The whole relation again, for the handles of the piece's categories (see stall above).
    fields:
      "handle,title,description,images.url,images.rank,*categories,*variants.calculated_price",
    limit: 1,
  })
  const product = products[0]
  return product ? toPieceDetail(product) : null
}

/**
 * What the stall can sell now of each of a piece's variants, by the variant's id, for the stock
 * line and the buy row (ADR 0076, ADR 0077). It reads Medusa at each request and is never cached,
 * so an Admin change or an order shows at the next request. Every visitor costs a read, since the
 * stock line is for everyone; a handle of the wrong shape costs none. A read that fails is
 * reported and gives no count, so the page shows no stock line, the buy row keeps Add to bag, and
 * the stall still decides at the press. The wait for the request comes before the catch, as in
 * readNewest.
 */
export async function readAvailable(handle: string): Promise<ReadonlyMap<string, Available>> {
  if (!isHandle(handle)) return new Map()
  await connection()
  try {
    const { products } = await readStore(StockList, storePath`/store/products`, {
      handle,
      // Medusa's guide adds each variant's count at the locations of the key's sales channel.
      fields:
        "variants.id,variants.manage_inventory,variants.allow_backorder,+variants.inventory_quantity",
      limit: 1,
    })
    const variants = products[0]?.variants ?? []
    return new Map(variants.map((variant) => [variant.id, availableOf(variant)]))
  } catch (error) {
    reportFailure("stock_read_failed", error)
    return new Map()
  }
}

/**
 * What the stall can sell now of each of a bag's variants, by the variant's id, in one read for
 * every line (ADR 0083). Like readAvailable it reads Medusa at each request and is never cached.
 * The ids come from the shopper's cart, which Medusa answered, and go into the query, never the
 * path. A variant the answer leaves out has no count, nor has any variant when the read fails,
 * which is reported: the bag still opens, and the stall decides at the next press.
 */
export async function readStock(
  variantIds: readonly string[]
): Promise<ReadonlyMap<string, Available>> {
  if (variantIds.length === 0) return new Map()
  await connection()
  try {
    const { variants } = await readStore(VariantList, storePath`/store/product-variants`, {
      id: variantIds,
      fields: "id,manage_inventory,allow_backorder,+inventory_quantity",
      limit: variantIds.length,
    })
    return new Map(variants.map((variant) => [variant.id, availableOf(variant)]))
  } catch (error) {
    reportFailure("stock_read_failed", error)
    return new Map()
  }
}
