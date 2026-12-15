import {
  CACHE_TAGS,
  CATALOG_FACET_VALUES_MAX,
  CATALOG_VALUE_MAX,
  CatalogProductResponse,
  CatalogResult,
  istDate,
  type AvailabilityState,
  type IsoDate,
  type CatalogProductDTO,
  type CatalogResultDTO,
  type CatalogTypeFacetValueDTO,
} from "@artisankatha/shared"
import { cacheLife, cacheTag } from "next/cache"
import { connection } from "next/server"
import { z } from "zod"

import { cardPiece, toListing, type Listing, type ListingQuery } from "@/lib/catalogue"
import { liveCraftCount, readLiveCraftRows } from "@/lib/crafts"
import { selectPlate, type HomePlate } from "@/lib/home"
import { isNotFound, productPath, readStore, storePath } from "@/lib/medusa/request"
import {
  availableOf,
  isHandle,
  StoreStock,
  toPieceDetail,
  type LiveStock,
  type Piece,
  type PieceDetail,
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

/** What the Store API's product list answers for one piece's stock, as far as the store reads it. */
const StockList = z.object({
  products: z.array(z.object({ variants: z.array(StoreStock).nullish() })),
})

/** What the Store API's variant list answers for a bag's stock, as far as the store reads it. */
const VariantList = z.object({ variants: z.array(StoreStock) })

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
/** A listing's query as the route takes it: a batch is a handle or left out, never null. */
type RouteQuery = Omit<ListingQuery, "batch"> & Readonly<{ batch?: string }>

function routeQuery({
  category,
  in_craft,
  batch,
  craft = [],
  type = [],
  price = [],
  sort,
  page,
}: ListingQuery): RouteQuery {
  const kept = (values: readonly string[]) =>
    values.filter((value) => value.length <= CATALOG_VALUE_MAX).slice(0, CATALOG_FACET_VALUES_MAX)
  return {
    ...(category === undefined ? {} : { category }),
    ...(in_craft === undefined ? {} : { in_craft }),
    // A handle longer than a value may be is no batch's, and the route would refuse it.
    ...(batch == null || batch.length > CATALOG_VALUE_MAX ? {} : { batch }),
    ...(kept(craft).length === 0 ? {} : { craft: kept(craft) }),
    ...(kept(type).length === 0 ? {} : { type: kept(type) }),
    ...(kept(price).length === 0 ? {} : { price: kept(price) }),
    ...(sort === undefined || sort === "newest" ? {} : { sort }),
    ...(page === undefined || page === 1 ? {} : { page }),
  }
}

/**
 * The day a card's arrival badge is judged on: today in India. A page reads it at each request,
 * after its catalogue's cached answer, so a badge leaves a card on the day its window ends, whatever the
 * cache keeps.
 */
export function storeToday(): IsoDate {
  return istDate(new Date())
}

/**
 * One page of a listing, from GET /store/catalog. It waits for a request first, so `next build`
 * never asks Medusa. The backend sorts, filters, counts and pages the stall (ADR 0110); a listing
 * the cache hasn't seen costs it a filter over the pieces it keeps, not a read of Postgres.
 */
export async function readCatalog(query: ListingQuery = {}): Promise<Listing> {
  await connection()
  return toListing(await catalogPage(routeQuery(query)), storeToday())
}

/**
 * The catalogue route's answer for one query, kept for an hour under the catalogue's tag. readHome
 * reads its two with this, since the plate needs what no listing shows; every other caller is here.
 * Whoever calls it waits for the request first.
 */
export async function catalogPage(query: RouteQuery): Promise<CatalogResultDTO> {
  "use cache"
  cacheLife("hours")
  cacheTag(CACHE_TAGS.catalog)
  return readStore(CatalogResult, storePath`/store/catalog`, query)
}

/**
 * One thing of the stall, for a part that a page can do without: `pick` takes it from the shop's
 * first page with no filter, the one entry every shopper shares. A read that fails is reported under
 * its label and gives the fallback, so the page still answers when Medusa doesn't (ADR 0038). The
 * wait for the request comes before the catch: a build's prerender stops there, and that is no
 * failure.
 */
async function fromStall<T>(
  label: string,
  fallback: T,
  pick: (stall: CatalogResultDTO) => T | Promise<T>
): Promise<T> {
  await connection()
  try {
    return await pick(await catalogPage({}))
  } catch (error) {
    reportFailure(label, error)
    return fallback
  }
}

/**
 * The shop's newest pieces, for a row under a page that isn't about them: the not-found page's
 * and the empty bag's. A failed read leaves the row out.
 */
export function readNewest(count: number): Promise<readonly Piece[]> {
  return fromStall("newest_pieces_unavailable", [], ({ cards }) => {
    const today = storeToday()
    return cards.slice(0, count).map((card) => cardPiece(card, today))
  })
}

/**
 * How many of a craft's pieces are for sale, for a piece's page: the craft passage's count, and a
 * sold piece's way on. A failed read gives none.
 */
export function readCraftCount(handle: string): Promise<number | null> {
  return fromStall<number | null>("craft_count_unavailable", null, (stall) =>
    liveCraftCount(stall, handle)
  )
}

/**
 * The item types with pieces for sale, for the Shop by type rail: the whole stall's, most sold
 * first, in the order the backend counts (ADR 0110), so a filtered shop and each kind of piece show
 * the same ones. A failed read leaves the rail out.
 */
export function readItemTypes(): Promise<readonly CatalogTypeFacetValueDTO[]> {
  return fromStall("item_types_unavailable", [], ({ facets }) => facets.type)
}

/** A craft as the menu's row shows it: plain data, since the browser draws the menu. */
export type MenuCraft = Readonly<{
  handle: string
  name: string
  /** Its home district, or null for a craft whose district no source records. */
  district: string | null
  /** The address of its newest piece's photograph, or null when none of its pieces has one. */
  photo: string | null
}>

/**
 * The crafts with pieces for sale, for the menu, most sold first. Every page's header asks. A failed
 * read leaves the crafts out of the menu.
 */
export function readMenuCrafts(): Promise<readonly MenuCraft[]> {
  return fromStall("menu_crafts_unavailable", [], async (stall) => {
    const rows = await readLiveCraftRows(stall)
    return rows.map(({ craft, district, images }) => ({
      handle: craft.handle,
      name: craft.name,
      district,
      photo: images[0]?.url ?? null,
    }))
  })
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
 * A piece's own page as the catalogue's product route answers it, or null when the store doesn't
 * show the piece: unknown, unpublished or hidden by the publish gate, which the route answers 404
 * alike (ADR 0114). A handle of the wrong shape costs no read. The page asks twice, for its title
 * and for itself, and the bag asks for each of its lines' pieces: each takes the one entry, so a
 * cold page reads the backend once.
 */
export async function readProduct(handle: string): Promise<CatalogProductDTO | null> {
  if (!isHandle(handle)) return null
  await connection()
  return productByHandle(handle)
}

/** The product route's answer for one handle, kept for an hour under the catalogue's tag. */
async function productByHandle(handle: string): Promise<CatalogProductDTO | null> {
  "use cache"
  cacheLife("hours")
  cacheTag(CACHE_TAGS.catalog)
  try {
    return await readStore(CatalogProductResponse, productPath(handle))
  } catch (error) {
    if (isNotFound(error)) return null
    throw error
  }
}

/** A piece as the bag and a page's metadata read it, from its product route, or null. */
export async function readPiece(handle: string): Promise<PieceDetail | null> {
  const answer = await readProduct(handle)
  return answer && toPieceDetail(answer)
}

/**
 * What the stall can sell now of each of a piece's variants, by the variant's id, for the stock
 * line and the buy row (ADR 0076, ADR 0077). It reads Medusa at each request and is never cached,
 * so an Admin change or an order shows at the next request. Every visitor costs a read, since the
 * stock line is for everyone; a handle of the wrong shape costs none. A read that fails is
 * reported and gives no count: the page's stock line falls back to the product route's cached
 * answer (ADR 0114), the buy row keeps Add to bag, and the stall still decides at the press. The
 * wait for the request comes before the catch, as in fromStall.
 */
export async function readAvailable(handle: string): Promise<LiveStock> {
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
export async function readStock(variantIds: readonly string[]): Promise<LiveStock> {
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

/**
 * The home's plate: the stall's first page, for its newest batch, and that batch's own first page,
 * two entries the shop shares. A batch is read only when the stall has one.
 */
export async function readPlate(): Promise<HomePlate> {
  await connection()
  const stall = await catalogPage({})
  const batch = stall.batches[0]
  return selectPlate(stall, batch ? await catalogPage({ batch: batch.handle }) : null)
}
