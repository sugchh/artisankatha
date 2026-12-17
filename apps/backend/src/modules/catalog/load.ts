import { CatalogCopy, type CacheTag, type GateContext } from "@artisankatha/shared"
import { logger } from "@medusajs/framework/logger"
import type { MedusaContainer } from "@medusajs/framework/types"
import {
  ContainerRegistrationKeys,
  QueryContext,
  getVariantAvailability,
} from "@medusajs/framework/utils"
import type Redis from "ioredis"

import { redisClient } from "../../lib/redis"
import { findWarehouseId, type Query } from "../../lib/warehouse"
import { revalidateStorefront } from "../../lib/storefront-revalidate"
import type { HoldsByItem } from "../checkout/holds"
import { readListingValues } from "./listing-values"
import { NOTHING_SOLD, soldLately } from "./sales"
import {
  PIECE_FIELDS,
  toPiece,
  toShownPiece,
  type Catalogue,
  type Piece,
  type ProductRow,
  type ShownPiece,
} from "./shape"

// The pieces the storefront may show, read once and kept (ADR 0110). Every shop address the
// storefront hasn't cached asks GET /store/catalog, so a script that makes up addresses would make
// the backend read every piece from Postgres each time. So the backend keeps one copy of the shaped
// pieces in Redis, and each backend process keeps the copy it read in memory: an address costs one
// small Redis read, for the copy's generation, and a filter in memory. The change subscriber
// (src/subscribers/storefront-revalidate.ts) and a save of a piece's facts forget the copy before
// they tell the storefront (refreshCatalogue), so the storefront's next read finds the change. The
// copy also ends an hour after it was saved, as the storefront's own entries do, since an order's
// stock change emits no event the subscriber hears. The copy carries what sold lately as well
// (sales.ts), so a sale moves the crafts and the item types with the next copy.

/** The store's one currency, as setup-store makes its region. */
const CURRENCY = "inr"

/** How long a copy lives, from its save. */
const COPY_SECONDS = 60 * 60

/**
 * The region whose prices a card shows, and what the gate needs to know about the store: its sales
 * channel for the storefront, the warehouse whose stock it checks, and the values its facts may
 * hold. Without a channel the gate reads none, so every piece names it as missing.
 */
async function readCatalogContext(
  query: Query
): Promise<{ regionId: string | null; gate: GateContext }> {
  const [{ data: stores }, { data: regions }, warehouseId, listingValues] = await Promise.all([
    query.graph({ entity: "store", fields: ["default_sales_channel_id"] }),
    query.graph({ entity: "region", fields: ["id"], filters: { currency_code: CURRENCY } }),
    findWarehouseId(query),
    readListingValues(query),
  ])
  return {
    regionId: regions[0]?.id ?? null,
    gate: {
      storefront_sales_channel_id: stores[0]?.default_sales_channel_id ?? "",
      warehouse_id: warehouseId,
      listing_values: listingValues,
    },
  }
}

/**
 * The products these filters name, each with its prices in the region and its facts, as the
 * publish gate reads them. Without the region no variant has a price.
 */
async function readRows(
  query: Query,
  regionId: string | null,
  filters: Readonly<Record<string, unknown>>
): Promise<ProductRow[]> {
  const { data } = await query.graph({
    entity: "product",
    fields: [...PIECE_FIELDS],
    filters,
    // The calculated price for the region: the number the cart charges. QueryContext marks the
    // object as context for the price, not as a filter.
    ...(regionId
      ? {
          context: {
            variants: {
              calculated_price: QueryContext({ region_id: regionId, currency_code: CURRENCY }),
            },
          },
        }
      : {}),
  })
  return data as ProductRow[]
}

/**
 * The pieces with these ids, whatever their status, each with the gate's verdict: what Admin's
 * facts form reads.
 */
export async function loadPieces(query: Query, ids: readonly string[]): Promise<Piece[]> {
  const { regionId, gate } = await readCatalogContext(query)
  const rows = await readRows(query, regionId, { id: [...ids] })
  return rows.map((row) => toPiece(row, gate))
}

/** Which pieces a read of the shown pieces takes, and the holds it takes off their stock. */
type ShownRead = Readonly<{ productIds?: readonly string[]; holds?: HoldsByItem }>

/**
 * Every piece the storefront may show, read from Postgres: the published products the publish
 * gate lets through, each with its prices in the store's region, its facts and its stock in the
 * storefront's sales channel, counted by Medusa's getVariantAvailability at the stock locations
 * linked to that channel. Without the channel or the region no piece has a card to show. The
 * availability route reads only the products it is asked about, with other shoppers' live holds
 * taken off their stock (ADR 0137); the catalogue's copy reads every piece, with none.
 */
export async function loadShownPieces(
  query: Query,
  { productIds, holds }: ShownRead = {}
): Promise<ShownPiece[]> {
  const { regionId, gate } = await readCatalogContext(query)
  const channelId = gate.storefront_sales_channel_id
  if (!channelId || !regionId) return []
  const filters = productIds
    ? { status: "published", id: [...productIds] }
    : { status: "published" }
  const rows = await readRows(query, regionId, filters)
  const variantIds = rows.flatMap((row) =>
    (row.variants ?? []).flatMap((variant) => (variant ? [variant.id] : []))
  )
  const counted =
    variantIds.length === 0
      ? {}
      : await getVariantAvailability(query, {
          variant_ids: variantIds,
          sales_channel_id: channelId,
        })
  const stock = Object.fromEntries(
    Object.entries(counted).map(([id, { availability }]) => [id, availability])
  )
  return rows.flatMap((row) => {
    const piece = toShownPiece(toPiece(row, gate), { ...gate, stock, holds })
    return piece ? [piece] : []
  })
}

/** The products these variants belong to, so the availability route judges a variant by its piece. */
export async function productIdsOfVariants(
  query: Query,
  variantIds: readonly string[]
): Promise<string[]> {
  const { data } = await query.graph({
    entity: "product_variant",
    fields: ["product_id"],
    filters: { id: [...variantIds] },
  })
  return [...new Set(data.flatMap((variant) => (variant.product_id ? [variant.product_id] : [])))]
}

/** Warns that a part of the catalogue failed, and why, in words a log may hold. */
const failed = (what: string, why: unknown) =>
  logger.warn(`catalog ${what} failed: ${why instanceof Error ? why.message : why}`)

/**
 * An error's name and code. A failed read's message holds its statement with the values in it,
 * which a log must not.
 */
const nameAndCode = (error: unknown): string =>
  error instanceof Error
    ? [error.name, "code" in error ? error.code : ""].filter(Boolean).join(" ")
    : typeof error

/**
 * The whole catalogue, read from Postgres. The orders failing never fails a listing: then nothing
 * counts as sold, the one with the most pieces for sale comes first, and the failure is a warning.
 */
export async function loadCatalogue(query: Query): Promise<Catalogue> {
  const [pieces, sold] = await Promise.all([
    loadShownPieces(query),
    soldLately(query).catch((error: unknown) => {
      failed("sales read", nameAndCode(error))
      return NOTHING_SOLD
    }),
  ])
  return { pieces, sold }
}

/**
 * The copy's keys, one set for each database, by its host and name, since tests and rehearsals
 * point backends with their own databases at one Redis. Forgetting the copy moves the generation
 * on, so a load that began before the forget writes its copy under a key nobody reads.
 */
function keysOf(scope: MedusaContainer) {
  const { projectConfig } = scope.resolve(ContainerRegistrationKeys.CONFIG_MODULE)
  const url = projectConfig.databaseUrl ? new URL(projectConfig.databaseUrl) : null
  const name = projectConfig.databaseName ?? url?.pathname.slice(1) ?? ""
  const database = `catalog:${url?.host ?? ""}/${name}`
  return {
    database,
    generation: `${database}:generation`,
    copy: (generation: string) => `${database}:shown:${generation}`,
  }
}

/** The copy as Redis holds it: the catalogue, and when it was saved, in milliseconds. */
type Copy = Catalogue & Readonly<{ saved_at: number }>

/**
 * The copy in a text from Redis, or null when the text isn't one: not JSON, or written by a
 * backend whose pieces had another shape, as after a deploy. Then the route loads afresh and the
 * load takes the copy's place.
 */
function copyOf(text: string): Copy | null {
  try {
    const parsed = CatalogCopy.safeParse(JSON.parse(text))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

/**
 * Whether a copy is less than an hour old. Redis drops its copy an hour after the write, which the
 * load came before, so for that long Redis still holds a copy that has had its hour.
 */
const isFresh = (copy: Copy): boolean => Date.now() - copy.saved_at < COPY_SECONDS * 1000

type Store = Pick<Redis, "get" | "set">

/** The fresh copy under a key, or a load from Postgres that becomes that copy. */
async function readOrLoad(
  redis: Store,
  key: string,
  load: () => Promise<Catalogue>
): Promise<Copy> {
  let text: string | null = null
  try {
    text = await redis.get(key)
  } catch (error) {
    failed("copy read", error)
  }
  const copy = text === null ? null : copyOf(text)
  if (copy && isFresh(copy)) return copy
  const fresh = { saved_at: Date.now(), ...(await load()) }
  try {
    await redis.set(key, JSON.stringify(fresh), "EX", COPY_SECONDS)
  } catch (error) {
    failed("copy write", error)
  }
  return fresh
}

/**
 * The copy each process holds, by database: its key, and the copy, or the read of it still under
 * way, so requests that arrive together share one read and one load.
 */
const held = new Map<string, Readonly<{ key: string; copy: Promise<Copy> }>>()

/** Loads under way while Redis can't be read, by database, so requests that arrive together share one. */
const loading = new Map<string, Promise<Catalogue>>()

function loadOnce(database: string, load: () => Promise<Catalogue>): Promise<Catalogue> {
  const running = loading.get(database)
  if (running) return running
  const started = load().finally(() => loading.delete(database))
  loading.set(database, started)
  return started
}

/**
 * The catalogue: the copy this process holds, while its generation is the current one and it is
 * less than an hour old; otherwise the copy in Redis, or a load from Postgres that becomes the
 * copy. Redis failing never fails a listing: the load answers, and the failure is a warning.
 */
export async function readCatalogue(
  scope: MedusaContainer,
  redis: Store = redisClient(),
  load: () => Promise<Catalogue> = () =>
    loadCatalogue(scope.resolve(ContainerRegistrationKeys.QUERY))
): Promise<Catalogue> {
  const keys = keysOf(scope)
  let generation: string
  try {
    generation = (await redis.get(keys.generation)) ?? "0"
  } catch (error) {
    failed("copy read", error)
    return loadOnce(keys.database, load)
  }
  const key = keys.copy(generation)
  const kept = held.get(keys.database)
  if (kept?.key === key) {
    const copy = await kept.copy
    if (isFresh(copy)) return copy
    // Of the requests that waited for a copy past its hour, the first begins the next read and the
    // rest join it.
    const next = held.get(keys.database)
    if (next !== kept && next?.key === key) return next.copy
  }
  const copy = readOrLoad(redis, key, load)
  held.set(keys.database, { key, copy })
  // A failed load leaves nothing held, so the next request tries again.
  copy.catch(() => held.get(keys.database)?.copy === copy && held.delete(keys.database))
  return copy
}

/** The pieces the storefront may show, for a route that puts no craft or item type in order. */
export async function shownPieces(scope: MedusaContainer): Promise<readonly ShownPiece[]> {
  return (await readCatalogue(scope)).pieces
}

/** Forgets the copy, so the next listing reads Postgres. A failure is a warning. */
export async function forgetShownPieces(
  scope: MedusaContainer,
  redis: Pick<Redis, "incr"> = redisClient()
): Promise<void> {
  try {
    await redis.incr(keysOf(scope).generation)
  } catch (error) {
    failed("copy forget", error)
  }
}

/**
 * Forgets the copy, then asks the storefront to drop these tags. The order matters: the
 * storefront's next read never finds the copy it was told is old.
 */
export async function refreshCatalogue(
  scope: MedusaContainer,
  tags: readonly CacheTag[]
): Promise<void> {
  await forgetShownPieces(scope)
  await revalidateStorefront(tags)
}
