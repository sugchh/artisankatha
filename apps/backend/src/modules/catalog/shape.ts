import {
  SHOT_TYPES,
  assertPublishable,
  availabilityStateOf,
  craftByHandle,
  findIndianState,
  isOwnValue,
  normalizeTerm,
  productDetailsFor,
  readArrivalBatch,
  readTypeMeta,
  resolveFacts,
  savedFacts,
  sellableCount,
  slugify,
  toPaise,
  type CatalogProductDTO,
  type CatalogShownPieceDTO,
  type CatalogSoldDTO,
  type Craft,
  type GateContext,
  type ImageNote,
  type ListingValues,
  type MalformedDetails,
  type Paise,
  type ProductDetails,
  type ProductStatus,
  type PublishableInput,
  type Readiness,
} from "@artisankatha/shared"

import { iso } from "../../lib/dates"
import type { HoldsByItem } from "../checkout/holds"

// One product row from Query, shaped in two steps. toPiece reads the row into the publish gate's
// input and runs the gate (ADR 0114). toShownPiece shapes a piece the gate shows into what a
// listing and the piece's own page read, and gives nothing for any other. The catalogue route
// reads every product once and filters, sorts and counts over the shown pieces (resolver.ts), so
// each rule about what a card or a piece's page says lives here, once.

/** Everything the shaper and the gate read of a product, as Query names it. */
export const PIECE_FIELDS = [
  "id",
  "handle",
  "title",
  "subtitle",
  "description",
  "status",
  "hs_code",
  "created_at",
  "updated_at",
  "type.value",
  "type.metadata",
  "collection.handle",
  "collection.title",
  "collection.metadata",
  "categories.id",
  "categories.name",
  "categories.handle",
  "categories.rank",
  "categories.is_active",
  "categories.is_internal",
  "images.id",
  "images.url",
  "images.rank",
  "sales_channels.id",
  "shipping_profile.id",
  "product_details.*",
  "variants.id",
  "variants.variant_rank",
  "variants.created_at",
  "variants.title",
  "variants.sku",
  "variants.manage_inventory",
  "variants.allow_backorder",
  "variants.weight",
  "variants.length",
  "variants.height",
  "variants.width",
  "variants.options.value",
  "variants.options.option.title",
  "variants.calculated_price.*",
  "variants.inventory_items.required_quantity",
  "variants.inventory_items.inventory.id",
  "variants.inventory_items.inventory.location_levels.location_id",
  "variants.inventory_items.inventory.location_levels.stocked_quantity",
] as const

type Ranked = Readonly<{ rank?: number | null }>

type VariantRow = Readonly<{
  id: string
  title?: string | null
  sku?: string | null
  variant_rank?: number | null
  created_at?: Date | string | null
  manage_inventory?: boolean | null
  allow_backorder?: boolean | null
  weight?: number | null
  length?: number | null
  height?: number | null
  width?: number | null
  options?: readonly (Readonly<{
    value: string
    option?: Readonly<{ title: string }> | null
  }> | null)[]
  calculated_price?: Readonly<{ calculated_amount?: number | null }> | null
  inventory_items?: readonly (Readonly<{
    required_quantity?: number | null
    inventory?: Readonly<{
      id?: string | null
      location_levels?: readonly (Readonly<{
        location_id: string
        stocked_quantity: number
      }> | null)[]
    }> | null
  }> | null)[]
}>

/** A product row as Query answers PIECE_FIELDS. Query's dates may be a Date or a string. */
export type ProductRow = Readonly<{
  id: string
  handle: string
  title: string
  subtitle?: string | null
  description?: string | null
  status: ProductStatus
  hs_code?: string | null
  created_at: Date | string
  updated_at: Date | string
  type?: Readonly<{ value: string; metadata?: unknown }> | null
  collection?: Readonly<{ handle: string; title: string; metadata?: unknown }> | null
  categories?: readonly (
    | (Ranked &
        Readonly<{
          id: string
          name: string
          handle: string
          is_active: boolean
          is_internal: boolean
        }>)
    | null
  )[]
  images?: readonly ((Ranked & Readonly<{ id: string; url: string }>) | null)[] | null
  sales_channels?: readonly (Readonly<{ id: string }> | null)[] | null
  shipping_profile?: Readonly<{ id: string }> | null
  product_details?: (Readonly<Record<string, unknown>> & { updated_at: Date | string }) | null
  variants?: readonly (VariantRow | null)[]
}>

/** One product read: its row, with its variants in Admin's order, the gate's input and verdict. */
export type Piece = Readonly<{
  row: Omit<ProductRow, "variants"> & Readonly<{ variants: readonly VariantRow[] }>
  input: PublishableInput
  readiness: Readiness
}>

/**
 * What the shaper needs beyond the row: the gate's context, how many of each variant the stall
 * holds in the storefront's sales channel, as Medusa's getVariantAvailability counts them
 * (load.ts), and, for the availability route's live read, the units other shoppers' live payment
 * holds take of each inventory item (ADR 0137). The cached catalogue passes no holds, so its cards
 * read the stock alone.
 */
export type CatalogContext = GateContext &
  Readonly<{ stock: Readonly<Record<string, number | null>>; holds?: HoldsByItem }>

/** A piece the storefront may show: its card, what the resolver reads, and its own page's parts. */
export type ShownPiece = CatalogShownPieceDTO

/** What the catalogue's routes read: the pieces the storefront may show, and what sold lately. */
export type Catalogue = Readonly<{ pieces: readonly ShownPiece[]; sold: CatalogSoldDTO }>

/** An item type's key in an address, made from its name: "storage-basket" for Storage basket. */
export const typeKeyOf = (type: Readonly<{ value: string }>): string => slugify(type.value)

const present = <T>(value: T | null | undefined): value is T => value != null

/**
 * A piece's specs as the catalogue's answer and the invoice's declaration name them: by their
 * words, not their keys (ADR 0122).
 */
export function specWords(
  specs: ReturnType<typeof resolveFacts>["specs"]
): CatalogProductDTO["facts"]["specs"] {
  return specs.map(({ spec, value, unit }) => ({
    term: spec.words,
    value,
    ...(unit === undefined ? {} : { unit }),
  }))
}

/**
 * The piece's facts: its row, read back through the shared schema. A row the schema no longer
 * accepts reads as malformed, which hides the piece and names each problem in Admin's panel, so
 * one odd row never fails every listing.
 */
function detailsOf(
  row: ProductRow,
  values: ListingValues
): ProductDetails | MalformedDetails | null {
  if (!row.product_details) return null
  const parsed = productDetailsFor(values).safeParse(row.product_details)
  if (parsed.success) return parsed.data
  return {
    malformed: true,
    problems: parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`),
  }
}

/** A variant's price in the store's region, the number the cart charges, or null without one. */
function priceOf(variant: VariantRow): Paise | null {
  const amount = variant.calculated_price?.calculated_amount
  return amount == null ? null : toPaise(amount)
}

/** The gate's input for one product row. */
function toPublishableInput(row: ProductRow, context: GateContext): PublishableInput {
  const variants = (row.variants ?? []).filter(present)
  return {
    product: {
      status: row.status,
      handle: row.handle,
      title: row.title,
      subtitle: row.subtitle ?? null,
      description: row.description ?? null,
      hs_code: row.hs_code ?? null,
      type: row.type
        ? { value: row.type.value, sku_code: readTypeMeta(row.type.metadata)?.sku_code ?? null }
        : null,
      categories: (row.categories ?? [])
        .filter(present)
        .map(({ id, is_active }) => ({ id, is_active })),
      images: (row.images ?? []).filter(present).map(({ id }) => ({ id })),
      sales_channel_ids: (row.sales_channels ?? []).filter(present).map(({ id }) => id),
      shipping_profile_id: row.shipping_profile?.id ?? null,
      collection: row.collection
        ? { arrived_on: readArrivalBatch(row.collection.metadata)?.arrived_on ?? null }
        : null,
      variants: variants.map((variant) => ({
        id: variant.id,
        sku: variant.sku ?? null,
        price_paise: priceOf(variant),
        manage_inventory: variant.manage_inventory ?? false,
        allow_backorder: variant.allow_backorder ?? false,
        weight: variant.weight ?? null,
        length: variant.length ?? null,
        height: variant.height ?? null,
        width: variant.width ?? null,
        inventory_items: (variant.inventory_items ?? []).filter(present).map((item) => ({
          required_quantity: item.required_quantity ?? 1,
          levels: (item.inventory?.location_levels ?? [])
            .filter(present)
            .map(({ location_id, stocked_quantity }) => ({ location_id, stocked_quantity })),
        })),
      })),
    },
    details: detailsOf(row, context.listing_values),
    context,
  }
}

/**
 * A piece's variants in Admin's order, which Query doesn't keep, so every reader of the piece
 * sees one order: the gate, the piece's page and Admin's form. A variant added later takes rank 0,
 * so creation order settles a tie, and the id settles two made in the same millisecond.
 */
function byVariantOrder(a: VariantRow, b: VariantRow): number {
  const time = (variant: VariantRow) => (variant.created_at ? iso(variant.created_at) : "")
  return (
    (a.variant_rank ?? 0) - (b.variant_rank ?? 0) ||
    time(a).localeCompare(time(b)) ||
    a.id.localeCompare(b.id)
  )
}

/** The gate run over one product row: the row with its variants ordered, its input, its verdict. */
export function toPiece(row: ProductRow, context: GateContext): Piece {
  const ordered = { ...row, variants: (row.variants ?? []).filter(present).sort(byVariantOrder) }
  const input = toPublishableInput(ordered, context)
  return { row: ordered, input, readiness: assertPublishable(input) }
}

/** The gallery's order: by what a photograph shows, the hero first, then by Admin's rank. */
const byShot = (a: Shot, b: Shot) =>
  SHOT_TYPES.indexOf(a.note.shot_type) - SHOT_TYPES.indexOf(b.note.shot_type) ||
  (a.image.rank ?? 0) - (b.image.rank ?? 0)

type Shot = Readonly<{
  image: Readonly<{ id: string; url: string; rank?: number | null }>
  note: ImageNote
}>

/**
 * The units of a variant that other shoppers' live holds take: for each of its inventory items,
 * the units held over the units one of the variant needs, rounded up, and the most of any item. A
 * piece's variant keeps one inventory item of one unit, so this is exact; a variant of several
 * would offer no more than the holds leave.
 */
function heldOf(variant: VariantRow, holds: HoldsByItem): number {
  return (variant.inventory_items ?? []).filter(present).reduce((most, item) => {
    const units = item.inventory?.id ? (holds[item.inventory.id] ?? 0) : 0
    return Math.max(most, Math.ceil(units / Math.max(1, item.required_quantity ?? 1)))
  }, 0)
}

/**
 * How many of the piece the stall can sell now, the sum over its variants, or null when any of
 * them has no count: a piece with such a variant states no count.
 */
function availableOf(counts: readonly (number | null)[]): number | null {
  if (!counts.every((count) => count !== null)) return null
  return counts.reduce((sum, count) => sum + count, 0)
}

/**
 * The piece's arrival batch: its collection, when the collection's metadata holds a day. A
 * collection without one is no batch, and the gate warns of it in Admin's panel.
 */
function batchOf(row: ProductRow): ShownPiece["batch"] {
  const arrival = readArrivalBatch(row.collection?.metadata)
  if (!row.collection || !arrival) return null
  return {
    handle: row.collection.handle,
    title: row.collection.title,
    arrived_on: arrival.arrived_on,
    note: arrival.note ?? null,
  }
}

/**
 * What a search reads of a piece itself. Its craft's other names are the registry's (resolver.ts).
 */
type SearchedParts = Readonly<{
  title: string
  subtitle: string | null
  craft: Pick<Craft, "name">
  type: Readonly<{ value: string; plural: string | null }>
  /** The names of the piece's public categories: "Textiles". */
  kinds: readonly string[]
  /** Its materials in words: "plant fibre". */
  materials: readonly string[]
  state: string
  district: string
  cluster: string | null
  skus: readonly string[]
}>

/**
 * A piece's search text: every word a search finds it by, folded, in one text. A search matches a
 * part of it too, so "pot" finds a teapot. An item type is in it by its singular and by the plural
 * its record names, so "diaries" finds a diary.
 */
export function searchTextOf(parts: SearchedParts): string {
  const { type } = parts
  const words = [
    parts.title,
    parts.subtitle,
    parts.craft.name,
    type.value,
    type.plural,
    ...parts.kinds,
    ...parts.materials,
    parts.state,
    parts.district,
    parts.cluster,
    ...parts.skus,
  ]
  return normalizeTerm(words.filter(present).join(" "))
}

/**
 * The piece a shopper may see, or null when they may not: the gate's verdict isn't "shown". The
 * gate has ruled out what the shaper reads: a shown piece has its facts, a craft, a state and a
 * district, a stock nature and a GST class, an item type, a note with alt text for every photograph
 * and a price for every variant. A variant's count is its stock less what other shoppers hold, and
 * it is temporarily reserved while their holds take the last of it.
 */
export function toShownPiece(
  piece: Piece,
  { stock, holds = {} }: CatalogContext
): ShownPiece | null {
  const { row } = piece
  const saved = savedFacts(piece.input.details)
  const details = saved && resolveFacts(saved, piece.input.context.listing_values)
  const state = details?.state_code ? findIndianState(details.state_code) : undefined
  if (
    piece.readiness.verdict !== "shown" ||
    !details?.craft_key ||
    !state ||
    !details.district ||
    !details.stock_nature ||
    !details.gst_rate_class
  ) {
    return null
  }
  if (!row.type) return null
  const registered = craftByHandle(details.craft_key)
  const craft = { handle: registered.handle, name: registered.name }
  const stockNature = details.stock_nature.behaves_as
  const method = details.making_method

  const images = (row.images ?? [])
    .filter(present)
    .flatMap((image) => {
      const note = details.image_notes.find((candidate) => candidate.image_id === image.id)
      return note ? [{ image, note }] : []
    })
    .sort(byShot)
    .map(({ image, note }) => ({
      id: image.id,
      url: image.url,
      alt: note.alt,
      shot_type: note.shot_type,
      is_actual_piece: note.is_actual_piece,
      licence: note.licence,
      credit: note.credit,
      requires_attribution: note.requires_attribution,
    }))

  const counted = row.variants.flatMap((variant) => {
    const price = priceOf(variant)
    if (price === null) return []
    const stocked = sellableCount(variant, stock[variant.id])
    // A variant nothing caps can always be sold, so no hold takes from it.
    const held = stocked === null ? 0 : Math.min(stocked, heldOf(variant, holds))
    return [{ variant, price, held, available: stocked === null ? null : stocked - held }]
  })
  const variants = counted.map(({ variant, price, held, available }) => ({
    id: variant.id,
    title: variant.title ?? "",
    sku: variant.sku ?? null,
    price_paise: price,
    options: (variant.options ?? [])
      .filter(present)
      .flatMap(({ value, option }) => (option ? [{ title: option.title, value }] : [])),
    availability: availabilityStateOf({
      available,
      stock_nature: stockNature,
      held_by_others: held,
    }),
    available_quantity: available,
  }))
  const available = availableOf(variants.map((variant) => variant.available_quantity))
  const heldByOthers = counted.reduce((sum, { held }) => sum + held, 0)
  const categories = (row.categories ?? [])
    .filter(present)
    .filter((category) => category.is_active && !category.is_internal)
    .sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0))
  const typeKey = typeKeyOf(row.type)
  const plural = readTypeMeta(row.type.metadata)?.plural ?? null
  const materials = details.materials.map((material) => material.words)
  const firstImage = images[0]
  const batch = batchOf(row)
  // A piece's page changes when the operator edits the product or saves its facts, so the card
  // carries the later of the two saves: the sitemap's date for the page.
  const updatedAt = [row.updated_at, row.product_details?.updated_at ?? row.updated_at]
    .map(iso)
    .reduce((later, save) => (save > later ? save : later))

  return {
    card: {
      id: row.id,
      handle: row.handle,
      title: row.title,
      craft,
      district: details.district,
      image: firstImage ? { url: firstImage.url, alt: firstImage.alt } : null,
      // The lowest price of the piece's variants, which the card shows as "from".
      price_paise: variants
        .map((variant) => variant.price_paise)
        .reduce((low, price) => (price < low ? price : low)),
      stock_nature: stockNature,
      is_assorted: details.is_assorted,
      availability: availabilityStateOf({
        available,
        stock_nature: stockNature,
        held_by_others: heldByOthers,
      }),
      available_quantity: available,
      arrived_on: batch?.arrived_on ?? null,
      updated_at: updatedAt,
    },
    created_at: iso(row.created_at),
    // A type whose name keeps no letter or digit makes no key an address could ask for.
    type:
      typeKey === ""
        ? null
        : {
            key: typeKey,
            label: row.type.value,
            plural,
          },
    categories: categories.map((category) => category.handle),
    batch,
    search_text: searchTextOf({
      title: row.title,
      subtitle: row.subtitle ?? null,
      craft: registered,
      type: { value: row.type.value, plural },
      kinds: categories.map((category) => category.name),
      materials,
      state: state.name,
      district: details.district,
      cluster: details.cluster,
      skus: variants.flatMap((variant) => (variant.sku ? [variant.sku] : [])),
    }),
    product: {
      handle: row.handle,
      title: row.title,
      subtitle: row.subtitle ?? null,
      description: row.description ?? null,
      type: { slug: typeKey, value: row.type.value },
      category: categories[0] ? { handle: categories[0].handle, name: categories[0].name } : null,
      images,
    },
    variants,
    facts: {
      craft_key: craft.handle,
      state_code: state.code,
      state_name: state.name,
      district: details.district,
      cluster: details.cluster,
      whats_included: details.whats_included,
      is_assorted: details.is_assorted,
      assorted_note: details.assorted_note,
      stock_nature: stockNature,
      stock_nature_words: isOwnValue(details.stock_nature.key) ? details.stock_nature.words : null,
      dispatch_days_min: details.dispatch_days_min,
      dispatch_days_max: details.dispatch_days_max,
      cod_eligible: details.cod_eligible,
      returnable: details.returnable,
      // "Other" says nothing a shopper could use.
      making_method: method && method.key !== "other" ? method.words : null,
      loom_type: details.loom_type,
      materials,
      specs: specWords(details.specs),
      care_text: details.care_text,
      gst_rate_class: details.gst_rate_class,
    },
  }
}
