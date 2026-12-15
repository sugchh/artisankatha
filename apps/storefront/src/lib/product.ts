import {
  availabilityStateOf,
  type AvailabilityState,
  type CatalogProductDTO,
  type LoomType,
  type MakingMethod,
  type ShotType,
  type SpecKey,
} from "@artisankatha/shared"

import { capitalise, creditCaption, fullStop, listInWords, pieceNoun } from "@/lib/copy"
import { isMadeToOrder, type Available, type LiveStock } from "@/lib/piece"
import { describeWhatsIncluded } from "@/lib/whats-included"

// A piece's rules: pure functions over the catalogue's product answer, the stock the stall can sell
// now and the address, so the page reads, then calls these, and every rule is tested without a
// backend (ADR 0114). The bag reads its option, policy and tag words here too. The words are the
// old store's, written once here; the copy rules any page writes are in lib/copy.ts.

export type ProductVariant = CatalogProductDTO["variants"][number]
type ProductFacts = CatalogProductDTO["facts"]
type ProductImage = CatalogProductDTO["product"]["images"][number]

/** A variant's state and count now, by the shared rule over its live count and the stock nature. */
type LiveState = Readonly<{ state: AvailabilityState; available: Available }>

/**
 * The variant's state from the count the stall gave at this request (ADR 0076), else the state the
 * product route's cached answer carried, as when the read failed (ADR 0114).
 */
export function liveStateOf(
  variant: Pick<ProductVariant, "id" | "availability" | "available_quantity">,
  facts: Pick<ProductFacts, "stock_nature">,
  live: LiveStock
): LiveState {
  const available = live.get(variant.id)
  if (available === undefined) {
    return { state: variant.availability, available: variant.available_quantity }
  }
  return { state: availabilityStateOf({ available, stock_nature: facts.stock_nature }), available }
}

/**
 * Each variant with its state and count now (liveStateOf), so the page chooses, pickes and states
 * from one reading of the stock.
 */
export function liveVariants(
  piece: Pick<CatalogProductDTO, "variants" | "facts">,
  live: LiveStock
): ProductVariant[] {
  return piece.variants.map((variant) => {
    const { state, available } = liveStateOf(variant, piece.facts, live)
    return { ...variant, availability: state, available_quantity: available }
  })
}

/**
 * The variant the page shows: the one `?variant=` names when the piece has it, else the first not
 * sold out, else the first, so a page opened without a choice offers one that can be bought. The
 * page hands it its variants as they stand now (liveVariants).
 */
export function selectVariant(
  variants: readonly ProductVariant[],
  param: string | readonly string[] | undefined
): ProductVariant {
  const first = variants[0]
  if (!first) throw new Error("a shown piece has at least one variant")
  const wanted = Array.isArray(param) ? param[0] : param
  return (
    variants.find((variant) => variant.id === wanted) ??
    variants.find((variant) => variant.availability !== "sold_out") ??
    first
  )
}

/** Why an option value can't be chosen, in the words beside it, or null when it can. */
const STATE_REASON: Readonly<Record<AvailabilityState, string | null>> = {
  in_stock: null,
  made_to_order: null,
  temporarily_reserved: "Temporarily reserved",
  sold_out: "Sold out",
}

type OptionChoice = Readonly<{
  value: string
  /** The variant this value leads to, given the selected variant's other values; null for a combination the piece doesn't come in. */
  variant_id: string | null
  selected: boolean
  reason: string | null
}>
export type OptionGroup = Readonly<{ title: string; choices: readonly OptionChoice[] }>

/**
 * Why an option value is no link, in the words beside it, or null when it is one: a combination the
 * piece doesn't come in, or one that can't be chosen now. The value chosen stays a link, so its
 * page opens again, its reason beside it.
 */
export function closedReason(choice: OptionChoice): string | null {
  if (choice.variant_id === null) return choice.reason ?? "Not available"
  return choice.selected ? null : choice.reason
}

/**
 * The option picker's groups: one for each option of the selected variant, its values in the
 * variants' order, each leading to the variant with this value and the selected variant's other
 * values. A combination the piece doesn't come in, or one sold out now, says why. A piece of one
 * variant has no picker.
 */
export function optionGroups(
  variants: readonly ProductVariant[],
  selected: ProductVariant,
  facts: Pick<ProductFacts, "stock_nature">,
  live: LiveStock
): OptionGroup[] {
  if (variants.length < 2) return []
  return selected.options.map(({ title }) => {
    const values = [
      ...new Set(
        variants.flatMap((variant) =>
          variant.options.filter((option) => option.title === title).map((option) => option.value)
        )
      ),
    ]
    return {
      title,
      choices: values.map((value) => {
        const wanted = selected.options.map((option) =>
          option.title === title ? { title, value } : option
        )
        const variant = variants.find((candidate) =>
          wanted.every((want) =>
            candidate.options.some(
              (option) => option.title === want.title && option.value === want.value
            )
          )
        )
        if (!variant) return { value, variant_id: null, selected: false, reason: "Not available" }
        return {
          value,
          variant_id: variant.id,
          selected: variant.id === selected.id,
          reason: STATE_REASON[liveStateOf(variant, facts, live).state],
        }
      }),
    }
  })
}

/**
 * The chosen option a piece's page, its phone bar, a bag line and the drawer name: "Blouse piece:
 * Not included", several options parted by commas; null for a piece of one variant.
 */
export function optionLine(
  piece: Readonly<{ variants: readonly unknown[] }>,
  variant: Pick<ProductVariant, "options">
): string | null {
  if (piece.variants.length < 2 || variant.options.length === 0) return null
  return variant.options.map((option) => `${option.title}: ${option.value}`).join(", ")
}

const day = (count: number) => `${count} ${count === 1 ? "day" : "days"}`

/** "21 to 28 days", "2 days". */
function dispatchRange(min: number, max: number): string {
  return min === max ? day(max) : `${min} to ${day(max)}`
}

/** The line under the stock line: when the piece leaves, under a truck or, made to order, a clock. */
export type DispatchLine = Readonly<{ icon: "truck" | "clock"; lead: string; rest: string }>

/**
 * The dispatch line for the selected variant's state: made to order is a fact, never a warning; a
 * piece in stock is ready to ship within its days at most; a sold piece, or one whose days aren't
 * recorded, has none. The publish gate keeps a made-to-order piece without its days hidden.
 */
export function dispatchLine(
  facts: Pick<ProductFacts, "dispatch_days_min" | "dispatch_days_max">,
  state: AvailabilityState
): DispatchLine | null {
  const { dispatch_days_min: min, dispatch_days_max: max } = facts
  if (state === "sold_out" || max === null) return null
  if (state === "made_to_order") {
    if (min === null) return null
    return {
      icon: "clock",
      lead: "Made after you order.",
      rest: `Leaves in ${dispatchRange(min, max)}.`,
    }
  }
  return { icon: "truck", lead: "Ready to ship.", rest: `Leaves within ${day(max)}.` }
}

type PolicyFacts = Pick<ProductFacts, "stock_nature" | "cod_eligible" | "returnable">

/**
 * A piece's cash-on-delivery fact, and its returns fact when it can't be returned, as sentences: a
 * made-to-order piece's refusals carry their reason. The returns window of a piece that can be
 * returned comes with the business record (slice 46).
 */
export function policySentences(facts: PolicyFacts): Readonly<{
  cod: string
  returns: string | null
}> {
  const because = isMadeToOrder(facts.stock_nature) ? " (made to order)" : ""
  return {
    cod: facts.cod_eligible ? "Cash on delivery available." : `No cash on delivery${because}.`,
    returns: facts.returnable ? null : `You can't return this piece${because}.`,
  }
}

/** A line of small words, in ink or muted. */
export type TonedLine = Readonly<{ text: string; tone: "ink" | "muted" }>

/** The service line under the buy row: made to order as one fact in ink, else the policy, muted. */
export function serviceLine(facts: PolicyFacts): TonedLine {
  if (isMadeToOrder(facts.stock_nature)) {
    return { text: "Made to order: no returns, no cash on delivery.", tone: "ink" }
  }
  const policy = policySentences(facts)
  return { text: [policy.cod, policy.returns].filter(Boolean).join(" "), tone: "muted" }
}

/**
 * The line over the phone bar's Add to bag: a made-to-order piece's terms in ink, else the chosen
 * option of a piece with more than one variant, muted, else none.
 */
export function buyBarLine(
  piece: Pick<CatalogProductDTO, "facts" | "variants">,
  selected: ProductVariant
): TonedLine | null {
  if (isMadeToOrder(piece.facts.stock_nature)) return serviceLine(piece.facts)
  const option = optionLine(piece, selected)
  return option ? { text: option, tone: "muted" } : null
}

/**
 * What follows the craft's name, which the page links, under a piece's title. A piece whose village
 * or cluster the operator named is from there: "Kantha from Nanoor, Birbhum, West Bengal." Without
 * one the line says only where the craft is at home: "Kantha, a craft of Birbhum, West Bengal."
 */
export function provenance({
  cluster,
  district,
  state_name,
}: Pick<ProductFacts, "cluster" | "district" | "state_name">): string {
  const place = `${district}, ${state_name}.`
  return cluster ? ` from ${cluster}, ${place}` : `, a craft of ${place}`
}

/** A sold piece's note: one sentence, and its link's words. */
export type SoldNote = Readonly<{ text: string; link: string }>

/**
 * The note on a sold piece's page: how many of the craft's pieces can still be bought, and the way
 * to them, or null when that isn't known or none is left. The sold piece is never counted, so they
 * are "other" pieces.
 */
export function soldNote(
  { name }: Pick<CatalogProductDTO["craft"], "name">,
  count: number | null
): SoldNote | null {
  if (!count) return null
  return {
    text: `${count} other ${name} ${pieceNoun(count)} ${count === 1 ? "is" : "are"} still in the stall.`,
    link: `See more ${name}`,
  }
}

// Every method and loom has its words, or null where the page states none: `other` says nothing
// about the hand, and an unknown loom nothing at all. A method added to the shared list must be
// worded here before this file compiles.
const MAKING_METHOD_LABEL: Readonly<Record<MakingMethod, string | null>> = {
  hand_block_printed: "Hand block printed",
  handwoven: "Handwoven",
  hand_embroidered: "Hand embroidered",
  hand_painted: "Hand painted",
  lost_wax_cast: "Lost-wax cast",
  hand_plaited: "Hand plaited",
  hand_carved: "Hand carved",
  wheel_thrown: "Wheel thrown",
  other: null,
}

const LOOM_LABEL: Readonly<Record<LoomType, string | null>> = {
  pit: "Pit loom",
  frame: "Frame loom",
  jacquard_handloom: "Jacquard handloom",
  unknown: null,
}

const SPEC_LABEL: Readonly<Record<SpecKey, string>> = {
  length: "Length",
  width: "Width",
  height: "Height",
  diameter: "Diameter",
  weight: "Weight",
  saree_length: "Saree length",
  blouse_piece: "Blouse piece",
  closure: "Closure",
  finish: "Finish",
  pattern: "Pattern",
  fibre_count: "Fibre count",
  dye: "Dyes",
}

/** The facts list holds at most this many rows. */
export const FACTS_MAX_ROWS = 6

/** One fact: its term and its words. A wide row's words are prose, written under the term. */
export type FactRow = Readonly<{ term: string; detail: string; wide?: true }>

/** A list's key as words: "plant_fibre" as "plant fibre". */
const words = (key: string) => key.replace(/_/g, " ")

/**
 * The facts list: one-line facts only, the material first, the making method when one is stated
 * (`other` says nothing about the hand), the loom of a handwoven piece, then the specs in their
 * order, six rows at most.
 */
export function factRows(
  facts: Pick<ProductFacts, "materials" | "making_method" | "loom_type" | "specs">
): FactRow[] {
  const rows: FactRow[] = []
  if (facts.materials.length > 0) {
    rows.push({ term: "Material", detail: capitalise(listInWords(facts.materials.map(words))) })
  }
  const method = facts.making_method && MAKING_METHOD_LABEL[facts.making_method]
  if (method) rows.push({ term: "Making method", detail: method })
  const loom = facts.making_method === "handwoven" && facts.loom_type && LOOM_LABEL[facts.loom_type]
  if (loom) rows.push({ term: "Loom", detail: loom })
  for (const spec of facts.specs) {
    rows.push({
      term: SPEC_LABEL[spec.key],
      detail: spec.unit ? `${spec.value} ${spec.unit}` : spec.value,
    })
  }
  return rows.slice(0, FACTS_MAX_ROWS)
}

/**
 * The rows under "About this piece": the facts list, then what the buyer receives, then the care
 * when the operator wrote it, both wide rows, since they can run to prose. An assorted design's
 * note stays beside the price.
 */
export function aboutRows(
  facts: Pick<
    ProductFacts,
    "materials" | "making_method" | "loom_type" | "specs" | "whats_included" | "care_text"
  >
): FactRow[] {
  const included = describeWhatsIncluded(facts.whats_included)
  return [
    ...factRows(facts),
    ...(included !== ""
      ? [{ term: "What's included", detail: included, wide: true as const }]
      : []),
    ...(facts.care_text ? [{ term: "Care", detail: facts.care_text, wide: true as const }] : []),
  ]
}

/** Each photograph's role, as the gallery names it. */
const SHOT_LABEL: Readonly<Record<ShotType, string>> = {
  hero: "The whole piece.",
  full: "The piece in full.",
  detail: "Up close.",
  scale: "For scale.",
  reverse: "The reverse.",
  label: "The label.",
  context: "In its setting.",
}

/** The first photograph's caption on an assorted design. */
export const ASSORTED_CAPTION = "This photo shows the full set. We choose the one you get."

/**
 * The caption under a small batch's photographs: its pieces are near-identical, so the photographs
 * show the batch and the buyer receives one of its pieces. It claims no making method and no count.
 */
export const BATCH_CAPTION =
  "These photos show the batch. Yours is one of its near-identical pieces."

/** What the gallery receives for each photograph: words only, so no schema reaches the browser. */
export type GalleryPhoto = Readonly<{
  url: string
  alt: string
  /** The shot's role, which names its thumbnail: "Up close." */
  label: string
  /** What the gallery writes under it while it is shown. */
  caption: string
  /** The caption is the batch caption, led by the camera. */
  batch: boolean
}>

/**
 * The gallery's photographs in Admin's order, each named by its role, or by the assorted
 * disclosure for the first photograph of an assorted design; captioned by the batch caption on a
 * small batch that isn't assorted, else by that name; then the credit, when its licence asks.
 * Each is described by its own alt text, or by the piece's name where it has none: the one place
 * the store stands in for a photograph's words.
 */
export function galleryPhotos(
  images: readonly ProductImage[],
  facts: Pick<ProductFacts, "is_assorted" | "stock_nature">,
  title: string
): GalleryPhoto[] {
  const batch = facts.stock_nature === "small_batch" && !facts.is_assorted
  return images.map((image, index) => {
    const label = index === 0 && facts.is_assorted ? ASSORTED_CAPTION : SHOT_LABEL[image.shot_type]
    const credit = creditCaption(image)
    return {
      url: image.url,
      alt: image.alt || title,
      label,
      caption: [batch ? BATCH_CAPTION : label, ...(credit ? [fullStop(credit)] : [])].join(" "),
      batch,
    }
  })
}

/** The tag on a made-to-order bag line: "Made to order, 21 to 28 days", or its words alone without them. */
export function madeToOrderTag(
  facts: Pick<ProductFacts, "dispatch_days_min" | "dispatch_days_max">
): string {
  const { dispatch_days_min: min, dispatch_days_max: max } = facts
  return min === null || max === null
    ? "Made to order"
    : `Made to order, ${dispatchRange(min, max)}`
}
