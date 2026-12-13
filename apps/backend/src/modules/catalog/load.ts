import { CatalogCard, type CacheTag } from "@artisankatha/shared"
import { logger } from "@medusajs/framework/logger"
import type { MedusaContainer, RemoteQueryFunction } from "@medusajs/framework/types"
import {
  ContainerRegistrationKeys,
  QueryContext,
  getVariantAvailability,
} from "@medusajs/framework/utils"
import type Redis from "ioredis"

import { redisClient } from "../../lib/redis"
import { revalidateStorefront } from "../../lib/storefront-revalidate"
import { PIECE_FIELDS, toShownPiece, type ProductRow, type ShownPiece } from "./shape"

// The pieces the storefront may show, read once and kept (ADR 0110). Every shop address the
// storefront hasn't cached asks GET /store/catalog, so a script that makes up addresses would make
// the backend read every piece from Postgres each time. So the backend keeps one copy of the shaped
// pieces in Redis, and each backend process keeps the copy it read in memory: an address costs one
// small Redis read, for the copy's generation, and a filter in memory. The change subscriber
// (src/subscribers/storefront-revalidate.ts) and a save of a piece's facts forget the copy before
// they tell the storefront (refreshCatalogue), so the storefront's next read finds the change. The
// copy also ends an hour after it was saved, as the storefront's own entries do, since an order's
// stock change emits no event the subscriber hears.

type Query = Omit<RemoteQueryFunction, symbol>

/** The store's one currency, as setup-store makes its region. */
const CURRENCY = "inr"

/** How long a copy lives, from its save. */
const COPY_SECONDS = 60 * 60

/** The store's sales channel for the storefront, and the region whose prices a card shows. */
async function readCatalogContext(query: Query) {
  const [{ data: stores }, { data: regions }] = await Promise.all([
    query.graph({ entity: "store", fields: ["default_sales_channel_id"] }),
    query.graph({ entity: "region", fields: ["id"], filters: { currency_code: CURRENCY } }),
  ])
  return {
    channelId: stores[0]?.default_sales_channel_id ?? null,
    regionId: regions[0]?.id ?? null,
  }
}

/**
 * Every piece the storefront may show, read from Postgres: the published products, each with its
 * prices in the store's region, its facts and its stock in the storefront's sales channel, counted
 * by Medusa's getVariantAvailability at the stock locations linked to that channel. Without the
 * channel or the region no piece has a card to show.
 */
export async function loadShownPieces(query: Query): Promise<ShownPiece[]> {
  const { channelId, regionId } = await readCatalogContext(query)
  if (!channelId || !regionId) return []
  const { data } = await query.graph({
    entity: "product",
    fields: [...PIECE_FIELDS],
    filters: { status: "published" },
    // The calculated price for the region: the number the cart charges. QueryContext marks the
    // object as context for the price, not as a filter.
    context: {
      variants: {
        calculated_price: QueryContext({ region_id: regionId, currency_code: CURRENCY }),
      },
    },
  })
  const rows = data as ProductRow[]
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
  const context = { storefront_sales_channel_id: channelId, stock }
  return rows.flatMap((row) => {
    const piece = toShownPiece(row, context)
    return piece ? [piece] : []
  })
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

/** The copy as Redis holds it: the pieces, and when they were saved, in milliseconds. */
type Copy = Readonly<{ saved_at: number; pieces: readonly ShownPiece[] }>

const isText = (value: unknown): value is string => typeof value === "string"

/** One piece read back from the copy, checked, or null when it isn't the shape this code writes. */
function pieceOf(value: unknown): ShownPiece | null {
  if (typeof value !== "object" || value === null) return null
  const { card, created_at, type, categories } = value as Record<string, unknown>
  const parsed = CatalogCard.safeParse(card)
  if (!parsed.success || !isText(created_at)) return null
  if (!Array.isArray(categories) || !categories.every(isText)) return null
  if (type === null) return { card: parsed.data, created_at, type, categories }
  const { key, label } = (type ?? {}) as Record<string, unknown>
  if (!isText(key) || !isText(label)) return null
  return { card: parsed.data, created_at, type: { key, label }, categories }
}

/**
 * The copy in a text from Redis, or null when the text isn't one: not JSON, or written by a
 * backend whose pieces had another shape, as after a deploy. Then the route loads afresh and the
 * load takes the copy's place.
 */
function copyOf(text: string): Copy | null {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return null
  }
  const { saved_at, pieces } = (value ?? {}) as Record<string, unknown>
  if (typeof saved_at !== "number" || !Array.isArray(pieces)) return null
  const checked = pieces.map(pieceOf)
  return checked.every((piece) => piece !== null) ? { saved_at, pieces: checked } : null
}

const failed = (what: string, error: unknown) =>
  logger.warn(`catalog copy ${what} failed: ${error instanceof Error ? error.message : error}`)

type Store = Pick<Redis, "get" | "set">

/** The copy under a key, or a load from Postgres that becomes that copy. */
async function readOrLoad(
  redis: Store,
  key: string,
  load: () => Promise<ShownPiece[]>
): Promise<Copy> {
  let text: string | null = null
  try {
    text = await redis.get(key)
  } catch (error) {
    failed("read", error)
  }
  const copy = text === null ? null : copyOf(text)
  if (copy) return copy
  const fresh = { saved_at: Date.now(), pieces: await load() }
  try {
    await redis.set(key, JSON.stringify(fresh), "EX", COPY_SECONDS)
  } catch (error) {
    failed("write", error)
  }
  return fresh
}

/**
 * The copy each process holds, by database: its key, and the copy, or the read of it still under
 * way, so requests that arrive together share one read and one load.
 */
const held = new Map<string, Readonly<{ key: string; copy: Promise<Copy> }>>()

/** Loads under way while Redis can't be read, by database, so requests that arrive together share one. */
const loading = new Map<string, Promise<ShownPiece[]>>()

function loadOnce(database: string, load: () => Promise<ShownPiece[]>): Promise<ShownPiece[]> {
  const running = loading.get(database)
  if (running) return running
  const started = load().finally(() => loading.delete(database))
  loading.set(database, started)
  return started
}

/**
 * The pieces the storefront may show: the copy this process holds, while its generation is the
 * current one and it is less than an hour old; otherwise the copy in Redis, or a load from
 * Postgres that becomes the copy. Redis failing never fails a listing: the load answers, and the
 * failure is a warning.
 */
export async function shownPieces(
  scope: MedusaContainer,
  redis: Store = redisClient(),
  load: () => Promise<ShownPiece[]> = () =>
    loadShownPieces(scope.resolve(ContainerRegistrationKeys.QUERY))
): Promise<readonly ShownPiece[]> {
  const keys = keysOf(scope)
  let generation: string
  try {
    generation = (await redis.get(keys.generation)) ?? "0"
  } catch (error) {
    failed("read", error)
    return loadOnce(keys.database, load)
  }
  const key = keys.copy(generation)
  const kept = held.get(keys.database)
  if (kept?.key === key) {
    const copy = await kept.copy
    if (Date.now() - copy.saved_at < COPY_SECONDS * 1000) return copy.pieces
  }
  const copy = readOrLoad(redis, key, load)
  held.set(keys.database, { key, copy })
  // A failed load leaves nothing held, so the next request tries again.
  copy.catch(() => held.get(keys.database)?.copy === copy && held.delete(keys.database))
  return (await copy).pieces
}

/** Forgets the copy, so the next listing reads Postgres. A failure is a warning. */
export async function forgetShownPieces(
  scope: MedusaContainer,
  redis: Pick<Redis, "incr"> = redisClient()
): Promise<void> {
  try {
    await redis.incr(keysOf(scope).generation)
  } catch (error) {
    failed("forget", error)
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
