import { isWholeRupees, type Paise } from "../money"
import { HANDLE_MAX, SLUG_PATTERN, foldAccents } from "../slug"
import { lintClaims } from "./claims"
import { asksForLoom, resolveFacts, type ProductDetails, type ResolvedFacts } from "./details"
import { skuPrefix, skuProblem } from "./sku"
import type { ListingValues } from "./values"

// The publish gate (ADR 0114): one pure function over one product's Medusa record and its facts,
// returning what the operator reads in Admin's facts panel and the verdict the catalogue applies
// on every read. A published piece with any blocker is served by no catalogue route and reads
// "Published but hidden from the store". Nothing refuses Admin's write, and nothing reaches a
// shopper until every blocker clears. A saved fact is the owner's word (ADR 0112), so the gate
// reads values alone, and it reads what a listing value behaves as, so one of the store's own is
// judged as a built-in one is (ADR 0122). The caller shapes Medusa's data into PublishableInput:
// this function reads no database and no environment. A piece's arrival batch is a warning, never a
// blocker: a piece with no batch is shown, with no "Arrived" badge.

export type ProductStatus = "draft" | "proposed" | "published" | "rejected"

export type PublishableVariant = Readonly<{
  id: string
  sku: string | null
  /** The variant's price in the store's region, in paise, or null when it has none. */
  price_paise: Paise | null
  manage_inventory: boolean
  allow_backorder: boolean
  weight: number | null
  length: number | null
  height: number | null
  width: number | null
  /** The variant's inventory items: how many of each one unit needs, and its stock at each location. */
  inventory_items: readonly Readonly<{
    required_quantity: number
    levels: readonly Readonly<{ location_id: string; stocked_quantity: number }>[]
  }>[]
}>

export type PublishableProduct = Readonly<{
  status: ProductStatus
  handle: string
  title: string
  subtitle: string | null
  description: string | null
  hs_code: string | null
  /** The item type, with the SKU code of its metadata when that is well formed (readTypeMeta). */
  type: Readonly<{ value: string; sku_code: string | null }> | null
  /** Its categories. One a shopper may browse is active and not internal. */
  categories: readonly Readonly<{ id: string; is_active: boolean; is_internal?: boolean }>[]
  images: readonly Readonly<{ id: string }>[]
  sales_channel_ids: readonly string[]
  shipping_profile_id: string | null
  /** Its collection, with the day of its ArrivalBatchV1 metadata, null when that is malformed. */
  collection: Readonly<{ arrived_on: string | null }> | null
  variants: readonly PublishableVariant[]
}>

/** A product_details row the shared schema no longer accepts. */
export type MalformedDetails = Readonly<{ malformed: true; problems: readonly string[] }>

/** What the gate needs to know about the store. */
export type GateContext = Readonly<{
  storefront_sales_channel_id: string
  /** The store's warehouse, the stock location setup-store makes; null while it has none. */
  warehouse_id: string | null
  /** The values the store's facts may hold, its own among them (./values). */
  listing_values: ListingValues
}>

export type PublishableInput = Readonly<{
  product: PublishableProduct
  /** The piece's facts; null when it has none, as a product made by a script has none. */
  details: ProductDetails | MalformedDetails | null
  context: GateContext
}>

export type BlockerCode =
  | "details_missing"
  | "details_malformed"
  | "craft_missing"
  | "item_type_missing"
  | "item_type_sku_code_missing"
  | "category_missing"
  | "whats_included_missing"
  | "assorted_note_missing"
  | "stock_nature_missing"
  | "one_of_a_kind_assorted"
  | "one_of_a_kind_variants"
  | "one_of_a_kind_overstocked"
  | "made_to_order_dispatch_days_missing"
  | "made_to_order_cod_eligible"
  | "made_to_order_returnable"
  | "state_code_missing"
  | "district_missing"
  | "materials_missing"
  | "size_spec_missing"
  | "image_missing"
  | "image_alt_missing"
  | "handle_malformed"
  | "variant_missing"
  | "sku_missing"
  | "sku_malformed"
  | "sku_prefix_mismatch"
  | "price_missing"
  | "price_not_whole_rupees"
  | "parcel_missing"
  | "hs_code_missing"
  | "gst_rate_class_missing"
  | "loom_type_missing"
  | "claim_unsupported"
  | "not_in_storefront_channel"
  | "shipping_profile_missing"
  | "warehouse_missing"
  | "inventory_level_missing"
  | "manage_inventory_off"
  | "backorders_on"

export type WarningCode =
  | "few_images"
  | "no_detail_or_scale_shot"
  | "subtitle_missing"
  | "arrival_batch_missing"
  | "arrival_batch_malformed"
  | "third_party_image_without_licence"

export type ReadinessProblem<Code extends string = string> = Readonly<{
  code: Code
  /** The operator's sentence. */
  message: string
  /** The fact, photograph or variant the problem is about, when it is about one. */
  subject?: string
  /** The claim word as the text wrote it, for the panel to show. */
  word?: string
}>

export type ReadinessVerdict = "shown" | "ready_to_publish" | "not_ready" | "published_but_hidden"

/** The panel's heading for each verdict. */
export const READINESS_HEADINGS: Readonly<Record<ReadinessVerdict, string>> = {
  shown: "Live on the store",
  ready_to_publish: "Ready to publish",
  not_ready: "Not ready to publish",
  published_but_hidden: "Published but hidden from the store",
}

export type Readiness = Readonly<{
  verdict: ReadinessVerdict
  heading: string
  /** No blocker remains: publishing, or staying published, shows the piece. */
  publishable: boolean
  blockers: readonly ReadinessProblem<BlockerCode>[]
  warnings: readonly ReadinessProblem<WarningCode>[]
}>

/**
 * How many of the variant its stock stands for, across every location: the most pieces any one
 * inventory item's stock could make, rounded up, so a kit holding exactly one piece's parts is 1
 * and a spare of any part counts as another. Reservations don't matter: a sold piece stays stocked
 * until it ships.
 */
function stockedUnits(variant: PublishableVariant): number {
  return Math.max(
    0,
    ...variant.inventory_items.map((item) => {
      const stocked = item.levels.reduce((sum, level) => sum + level.stocked_quantity, 0)
      return Math.ceil(stocked / Math.max(1, item.required_quantity))
    })
  )
}

/** A piece's saved facts, or null when it has none or they no longer read. */
export function savedFacts(details: PublishableInput["details"]): ProductDetails | null {
  return details && !("malformed" in details) ? details : null
}

/**
 * The <CRAFT>-<TYPE> prefix every SKU of the piece shares: its craft's code and its item type's
 * code, or null while either is unknown. The gate checks each SKU against it, and Admin's facts
 * route suggests SKUs with it.
 */
export function skuPrefixOf(input: PublishableInput): string | null {
  return skuPrefix(
    savedFacts(input.details)?.craft_key ?? null,
    input.product.type?.sku_code ?? null
  )
}

/**
 * The operator's sentence for a handle the store's addresses refuse, or null when they take it.
 * Medusa makes the handle from the title and keeps letters of any script ("Papier-mâché Chhau
 * mask" becomes papier-mâché-chhau-mask), so the sentence offers the handle with its accents taken
 * off when that alone mends it, and never one that drops a letter, a digit or a word.
 */
function handleSentence(handle: string): string | null {
  if (handle === "") return "The piece has no handle"
  if (handle.length > HANDLE_MAX) return `The handle is longer than ${HANDLE_MAX} characters`
  if (SLUG_PATTERN.test(handle)) return null
  const rule = `The handle ${handle} does not follow lower-case a to z, digits and single hyphens`
  const folded = foldAccents(handle)
  return SLUG_PATTERN.test(folded) ? `${rule}; retype it as ${folded}` : rule
}

/** What each group of rules adds its problems to. */
type Problems = Readonly<{
  blocker: (code: BlockerCode, message: string, subject?: string) => void
  warning: (code: WarningCode, message: string, subject?: string) => void
  claim: (problem: ReadinessProblem<"claim_unsupported">) => void
}>

/**
 * The rules on the facts: the craft, what's included, the stock nature and what it asks, the state
 * and district the piece comes from, at least one material, a size with its unit, a note with alt
 * text for every photograph, a loom for a handwoven piece, and the photograph warnings.
 */
function factRules(details: ResolvedFacts, product: PublishableProduct, add: Problems): void {
  if (!details.craft_key) add.blocker("craft_missing", "The craft is not set")
  if (details.whats_included.items.length === 0) {
    add.blocker("whats_included_missing", "What's included has no item")
  }
  if (details.is_assorted && !details.assorted_note) {
    add.blocker("assorted_note_missing", "An assorted design needs its note")
  }

  // A one-of-a-kind piece is one object: not assorted, one variant, and at most one in stock at
  // any location, checked on every read, so a later edit that breaks it hides the piece. A
  // made-to-order piece has its dispatch days, takes no cash and no returns.
  const nature = details.stock_nature?.behaves_as
  if (!nature) {
    add.blocker("stock_nature_missing", "The stock nature is not set")
  } else if (nature === "one_of_a_kind") {
    if (details.is_assorted) {
      add.blocker("one_of_a_kind_assorted", "A one-of-a-kind piece cannot be an assorted design")
    }
    if (product.variants.length > 1) {
      add.blocker(
        "one_of_a_kind_variants",
        `A one-of-a-kind piece has ${product.variants.length} variants; it needs exactly one`
      )
    }
    const stocked = product.variants.reduce((sum, variant) => sum + stockedUnits(variant), 0)
    if (stocked > 1) {
      add.blocker(
        "one_of_a_kind_overstocked",
        `A one-of-a-kind piece has ${stocked} in stock; it can have at most 1`
      )
    }
  } else if (nature === "made_to_order") {
    if (details.dispatch_days_min === null || details.dispatch_days_max === null) {
      add.blocker(
        "made_to_order_dispatch_days_missing",
        "A made-to-order piece needs dispatch days"
      )
    }
    if (details.cod_eligible) {
      add.blocker("made_to_order_cod_eligible", "A made-to-order piece cannot be cash on delivery")
    }
    if (details.returnable) {
      add.blocker("made_to_order_returnable", "A made-to-order piece is not returnable")
    }
  }

  if (!details.state_code) add.blocker("state_code_missing", "The state is not set")
  if (!details.district) add.blocker("district_missing", "The district is not set")
  if (details.materials.length === 0) add.blocker("materials_missing", "No material is recorded")
  if (!details.specs.some(({ spec, unit }) => spec.is_size && unit)) {
    add.blocker("size_spec_missing", "No size is recorded with its unit")
  }
  for (const image of product.images) {
    const note = details.image_notes.find((candidate) => candidate.image_id === image.id)
    if (!note || note.alt === "") {
      add.blocker("image_alt_missing", "A photograph has no alt text", image.id)
    }
  }
  if (!details.gst_rate_class) {
    add.blocker("gst_rate_class_missing", "The GST rate class is not set")
  }
  if (asksForLoom(details) && !details.loom_type) {
    add.blocker("loom_type_missing", "A handwoven piece needs its loom type")
  }

  // The photograph warnings read the notes of the piece's current photographs only: a photograph
  // removed in Medusa's Media leaves its note behind.
  const currentNotes = details.image_notes.filter((note) =>
    product.images.some((image) => image.id === note.image_id)
  )
  if (!currentNotes.some((note) => note.shot_type === "detail" || note.shot_type === "scale")) {
    add.warning("no_detail_or_scale_shot", "No detail or scale photograph")
  }
  for (const note of currentNotes) {
    if (note.source === "third_party" && !note.licence) {
      add.warning(
        "third_party_image_without_licence",
        "A third-party photograph has no licence",
        note.image_id
      )
    }
  }
}

/**
 * No claim word without the fact behind it, in the title, the subtitle, the description and the
 * alt text of each photograph. Without facts, nothing supports a claim.
 */
function claimRules(
  details: ResolvedFacts | null,
  product: PublishableProduct,
  add: Problems
): void {
  const lint = (label: string, text: string | null, subject: string) => {
    for (const finding of lintClaims(text ?? "", details)) {
      add.claim({
        code: "claim_unsupported",
        message: `${label} says "${finding.word}", which ${finding.reason}`,
        subject,
        word: finding.word,
      })
    }
  }
  lint("The title", product.title, "title")
  lint("The subtitle", product.subtitle, "subtitle")
  lint("The description", product.description, "description")
  for (const image of product.images) {
    const note = details?.image_notes.find((candidate) => candidate.image_id === image.id)
    lint("The alt text of a photograph", note?.alt ?? null, image.id)
  }
}

/**
 * The rules on Medusa's record of the piece: an item type with its SKU code, a category a shopper
 * may browse, a photograph, a handle the piece's page can open, and at least one variant, each
 * with a SKU that keeps the rule with the piece's prefix, a price in whole rupees, a weight and
 * its dimensions. Then the HS code, the storefront's sales channel and a shipping profile.
 */
function productRules(input: PublishableInput, add: Problems): void {
  const { product, context } = input
  if (!product.type) {
    add.blocker("item_type_missing", "The item type is not set")
  } else if (!product.type.sku_code) {
    add.blocker(
      "item_type_sku_code_missing",
      `The item type ${product.type.value} has no three-letter SKU code in its metadata`
    )
  }
  if (!product.categories.some((category) => category.is_active && !category.is_internal)) {
    add.blocker("category_missing", "The piece is in no active category")
  }
  if (product.images.length === 0) add.blocker("image_missing", "The piece has no photograph")
  const handleIssue = handleSentence(product.handle)
  if (handleIssue !== null) add.blocker("handle_malformed", handleIssue, "handle")
  if (product.variants.length === 0) add.blocker("variant_missing", "The piece has no variant")

  const prefix = skuPrefixOf(input)
  for (const variant of product.variants) {
    const label = variant.sku ?? variant.id
    const skuIssue = skuProblem(variant.sku, prefix)
    if (skuIssue === "sku_missing") {
      add.blocker("sku_missing", `Variant ${label} has no SKU`, variant.id)
    } else if (skuIssue === "sku_malformed") {
      add.blocker(
        "sku_malformed",
        `The SKU ${label} does not follow <CRAFT>-<TYPE>-<NNN>, as in KANTHA-SAR-001`,
        variant.id
      )
    } else if (skuIssue === "sku_prefix_mismatch") {
      add.blocker(
        "sku_prefix_mismatch",
        `The SKU ${label} does not start with ${prefix}, the piece's craft and item type`,
        variant.id
      )
    }
    if (variant.price_paise === null) {
      add.blocker("price_missing", `Variant ${label} has no INR price`, variant.id)
    } else if (!isWholeRupees(variant.price_paise)) {
      add.blocker(
        "price_not_whole_rupees",
        `Variant ${label} is not priced in whole rupees`,
        variant.id
      )
    }
    if (
      variant.weight === null ||
      variant.length === null ||
      variant.height === null ||
      variant.width === null
    ) {
      add.blocker("parcel_missing", `Variant ${label} has no weight or dimensions`, variant.id)
    }
  }

  if (!product.hs_code) add.blocker("hs_code_missing", "The HSN code is not set")
  if (!product.sales_channel_ids.includes(context.storefront_sales_channel_id)) {
    add.blocker("not_in_storefront_channel", "The piece is not in the storefront sales channel")
  }
  if (!product.shipping_profile_id) {
    add.blocker("shipping_profile_missing", "The piece has no shipping profile")
  }
}

/**
 * The rules on the stock: the store has a warehouse, every inventory item of every variant has a
 * level there, its stock managed and no sale past it.
 */
function stockRules(input: PublishableInput, add: Problems): void {
  const warehouseId = input.context.warehouse_id
  if (warehouseId === null) {
    add.blocker("warehouse_missing", "The store has no warehouse: run setup-store")
  }
  for (const variant of input.product.variants) {
    const label = variant.sku ?? variant.id
    const stockedThere =
      variant.inventory_items.length > 0 &&
      variant.inventory_items.every((item) =>
        item.levels.some((level) => level.location_id === warehouseId)
      )
    if (warehouseId !== null && !stockedThere) {
      add.blocker(
        "inventory_level_missing",
        `Variant ${label} has no stock level at the warehouse`,
        variant.id
      )
    }
    if (!variant.manage_inventory) {
      add.blocker("manage_inventory_off", `Variant ${label} does not manage inventory`, variant.id)
    }
    if (variant.allow_backorder) {
      add.blocker("backorders_on", `Variant ${label} allows backorders`, variant.id)
    }
  }
}

/** The readiness of one piece: its blockers, its warnings and the verdict the store applies. */
export function assertPublishable(input: PublishableInput): Readiness {
  const blockers: ReadinessProblem<BlockerCode>[] = []
  const warnings: ReadinessProblem<WarningCode>[] = []
  const add: Problems = {
    blocker: (code, message, subject) =>
      blockers.push(subject === undefined ? { code, message } : { code, message, subject }),
    warning: (code, message, subject) =>
      warnings.push(subject === undefined ? { code, message } : { code, message, subject }),
    claim: (problem) => blockers.push(problem),
  }

  const saved = savedFacts(input.details)
  const details = saved && resolveFacts(saved, input.context.listing_values)
  if (input.details === null) {
    add.blocker("details_missing", "The listing details have not been entered")
  } else if (details === null) {
    const problems = "problems" in input.details ? input.details.problems : []
    add.blocker(
      "details_malformed",
      `The saved listing details no longer match the current vocabularies: ${problems.join("; ")}`
    )
  } else {
    factRules(details, input.product, add)
  }
  claimRules(details, input.product, add)
  productRules(input, add)
  stockRules(input, add)
  if (input.product.images.length < 3) add.warning("few_images", "Fewer than three photographs")
  if (!input.product.subtitle) add.warning("subtitle_missing", "No subtitle")
  if (input.product.collection === null) {
    add.warning("arrival_batch_missing", "No arrival batch")
  } else if (input.product.collection.arrived_on === null) {
    add.warning("arrival_batch_malformed", "The arrival batch's day is malformed (ArrivalBatchV1)")
  }

  const publishable = blockers.length === 0
  const published = input.product.status === "published"
  const verdict: ReadinessVerdict = published
    ? publishable
      ? "shown"
      : "published_but_hidden"
    : publishable
      ? "ready_to_publish"
      : "not_ready"
  return { verdict, heading: READINESS_HEADINGS[verdict], publishable, blockers, warnings }
}
