import {
  CRAFTS,
  ProductDetailsV1,
  asksForLoom,
  findIndianState,
  productDetailsFor,
  resolveFacts,
  type ImageNote,
  type ListingValue,
  type ListingValues,
  type ProductDetails,
  type ProductDetailsBodyInput,
  type ProductDetailsDTO,
  type ProductDetailsImageDTO,
  type ProductDetailsVariantDTO,
  type Spec,
} from "@artisankatha/shared"

// The facts form's state and what a save posts (ADR 0113): the facts as the shared schema shapes
// them, and the SKU field of each variant. Every rule stays in the shared schema, which the route
// checks a save against, and the readiness each answer carries says what is still missing
// (ADR 0114). The form reads the schema before a save only to say beside a field what to fix, in
// the operator's words.

export type ListingForm = {
  details: ProductDetails
  /** The SKU field of each variant, by variant id: its SKU, or the suggestion when it needs one. */
  skus: Record<string, string>
}

export type VariantSkuState = Pick<ProductDetailsVariantDTO, "id" | "sku">

/**
 * The form a piece opens as: its saved facts, or the schema's defaults before the first save, and
 * each variant's SKU, or the SKU the readiness suggests when the variant needs one.
 */
export function formOf(dto: ProductDetailsDTO): ListingForm {
  const suggested = new Map(dto.readiness.sku_suggestions.map((s) => [s.variant_id, s.sku]))
  return {
    details: dto.details ?? ProductDetailsV1.parse({}),
    skus: Object.fromEntries(
      dto.variants.map((variant) => [variant.id, suggested.get(variant.id) ?? variant.sku ?? ""])
    ),
  }
}

/** A text field as a save posts it: trimmed, and not entered once cleared. */
function entered(value: string | null | undefined): string | null {
  const text = value?.trim() ?? ""
  return text === "" ? null : text
}

/**
 * The facts as a save posts them: text trimmed, a cleared field as not entered, and a row left
 * blank left out. The shared schema keeps a loom only for a piece woven by hand (asksForLoom).
 */
function posted(details: ProductDetails): ProductDetails {
  return {
    ...details,
    district: entered(details.district),
    cluster: entered(details.cluster),
    assorted_note: entered(details.assorted_note),
    care_text: entered(details.care_text),
    whats_included: {
      items: details.whats_included.items.flatMap((row) => {
        const [item, note] = [entered(row.item), entered(row.note)]
        if (item === null) return []
        return [
          note === null ? { quantity: row.quantity, item } : { quantity: row.quantity, item, note },
        ]
      }),
      excludes: details.whats_included.excludes.flatMap((exclude) => entered(exclude) ?? []),
    },
    specs: details.specs.flatMap((spec) => {
      const [value, unit] = [entered(spec.value), entered(spec.unit)]
      if (value === null) return []
      return [unit === null ? { key: spec.key, value } : { key: spec.key, value, unit }]
    }),
    image_notes: details.image_notes.map((note) => ({
      ...note,
      licence: entered(note.licence),
      credit: entered(note.credit),
    })),
  }
}

/**
 * What a save posts: the facts as `posted` reads them, and each SKU in the form that differs from
 * its variant's, the suggestion included, so saving writes it.
 */
export function bodyOf(
  form: ListingForm,
  variants: readonly VariantSkuState[]
): ProductDetailsBodyInput {
  return {
    details: posted(form.details),
    variants: variants.flatMap((variant) => {
      const sku = (form.skus[variant.id] ?? "").trim()
      return sku !== "" && sku !== variant.sku ? [{ id: variant.id, sku }] : []
    }),
  }
}

/** The fields a save can be refused for before it is sent. */
export const PROBLEM_FIELDS = ["dispatch_days_min", "dispatch_days_max"] as const
export type ProblemField = (typeof PROBLEM_FIELDS)[number]
export type Problems = Partial<Record<ProblemField, string>>

const isProblemField = (field: unknown): field is ProblemField =>
  PROBLEM_FIELDS.some((known) => known === field)

/** What to fix before a save, by field: what the shared schema refuses, in the operator's words. */
export function problemsOf(details: ProductDetails, values: ListingValues): Problems {
  const parsed = productDetailsFor(values).safeParse(details)
  if (parsed.success) return {}
  const problems: Problems = {}
  for (const issue of parsed.error.issues) {
    const field = issue.path[0]
    if (!isProblemField(field) || problems[field]) continue
    // Any other refusal can't come from the form's fields, so the route answers it.
    switch (issue.code) {
      case "too_big":
        problems[field] = `Type ${issue.maximum} days or fewer.`
        break
      case "custom":
        problems[field] =
          `This is more than the days at most. Type ${String(details.dispatch_days_max)} or fewer.`
        break
    }
  }
  return problems
}

/** What a fact not saved yet shows, as in Medusa's own sections. */
export const NOT_SAVED = "-"

export type SummaryRow = Readonly<{ label: string; value: string }>

/** Dispatch days as they were saved: a range, one number, or the one end that was entered. */
function dispatchDaysOf({ dispatch_days_min: min, dispatch_days_max: max }: ProductDetails) {
  if (min !== null && max !== null) return min === max ? `${min}` : `${min} to ${max}`
  if (min !== null) return `At least ${min}`
  if (max !== null) return `Up to ${max}`
  return NOT_SAVED
}

const yesOrNo = (value: boolean) => (value ? "Yes" : "No")

/** What's included as a sentence: "1 hand fan, 2 tassel; not included: stand". */
function includedOf({ whats_included: { items, excludes } }: ProductDetails) {
  if (items.length === 0) return NOT_SAVED
  const listed = items.map((row) => `${row.quantity} ${row.item}`).join(", ")
  return excludes.length > 0 ? `${listed}; not included: ${excludes.join(", ")}` : listed
}

/** How many of the piece's photographs have alt text in their note. A removed one's note stays saved. */
function altTextOf(details: ProductDetails, images: readonly ProductDetailsImageDTO[]) {
  if (images.length === 0) return "No photographs"
  const described = images.filter((image) =>
    details.image_notes.some((note) => note.image_id === image.id && note.alt !== "")
  ).length
  return `${described} of ${images.length}`
}

/** A list of keys as words, or NOT_SAVED for none. */
const listOf = (values: readonly string[]) => (values.length > 0 ? values.join(", ") : NOT_SAVED)

/**
 * The widget's rows: every fact, always, in the form's order, and NOT_SAVED before a save. The
 * loom has a row only for a piece woven by hand, the one piece the form asks it for.
 */
export function summaryOf(
  details: ProductDetails | null,
  images: readonly ProductDetailsImageDTO[],
  values: ListingValues
): readonly SummaryRow[] {
  const row = (label: string, value: (facts: ProductDetails) => string): SummaryRow => ({
    label,
    value: details ? value(details) : NOT_SAVED,
  })
  return [
    row(
      "Craft",
      (facts) => CRAFTS.find(({ handle }) => handle === facts.craft_key)?.name ?? NOT_SAVED
    ),
    row("State", (facts) => (facts.state_code ? stateNameOf(facts.state_code) : NOT_SAVED)),
    row("District", (facts) => facts.district ?? NOT_SAVED),
    row("Cluster", (facts) => facts.cluster ?? NOT_SAVED),
    row("What's included", includedOf),
    row("Assorted design", (facts) =>
      facts.is_assorted ? (facts.assorted_note ?? "Yes, with no note") : "No"
    ),
    row("Stock nature", (facts) =>
      facts.stock_nature ? nameOf(values.stock_nature, facts.stock_nature) : NOT_SAVED
    ),
    row("Dispatch days", dispatchDaysOf),
    row("Cash on delivery", (facts) => yesOrNo(facts.cod_eligible)),
    row("Returnable", (facts) => yesOrNo(facts.returnable)),
    row("Making method", (facts) =>
      facts.making_method ? nameOf(values.making_method, facts.making_method) : NOT_SAVED
    ),
    ...(details && asksForLoom(resolveFacts(details, values))
      ? [row("Loom type", (facts) => (facts.loom_type ? labelOf(facts.loom_type) : NOT_SAVED))]
      : []),
    row("Materials", (facts) => listOf(facts.materials.map((key) => nameOf(values.material, key)))),
    row("Specs", (facts) =>
      listOf(
        facts.specs.map((spec) =>
          [nameOf(values.spec, spec.key), spec.value, spec.unit].filter(Boolean).join(" ")
        )
      )
    ),
    row("Care", (facts) => facts.care_text ?? NOT_SAVED),
    row("GST rate class", (facts) =>
      facts.gst_rate_class ? labelOf(facts.gst_rate_class) : NOT_SAVED
    ),
    row("Photographs with alt text", (facts) => altTextOf(facts, images)),
  ]
}

/**
 * A photograph's note before the operator writes one: no alt text yet, the first photograph the
 * hero shot and the rest full shots, the operator's own photograph, and nothing claimed about it.
 */
export function blankNote(imageId: string, position: number): ImageNote {
  return {
    image_id: imageId,
    alt: "",
    shot_type: position === 0 ? "hero" : "full",
    is_actual_piece: false,
    source: "operator_photo",
    licence: null,
    credit: null,
    requires_attribution: false,
  }
}

type Values = ReadonlyMap<string, ListingValue>

/**
 * A listing value as the operator reads it: its words with a capital first, and whether it is
 * retired. A key the store doesn't know reads as the key.
 */
export function nameOf(values: Values, key: string): string {
  const value = values.get(key)
  if (!value) return key
  return `${capitalised(value.words)}${value.retired ? " (retired)" : ""}`
}

/**
 * The keys a fact's list offers: every value but the retired ones, and a retired one the piece has,
 * so the form shows what is saved.
 */
export const offered = <Value extends ListingValue>(
  values: ReadonlyMap<string, Value>,
  chosen: readonly (string | null)[]
): Value["key"][] =>
  [...values.values()]
    .filter((value) => !value.retired || chosen.includes(value.key))
    .map((value) => value.key)

/**
 * A spec's row once it names another spec: the unit the operator typed stays, and one that came with
 * the old spec gives way to the new spec's own.
 */
export function renamedSpec(
  { unit, ...spec }: Spec,
  key: Spec["key"],
  values: ListingValues["spec"]
): Spec {
  const typed = unit && unit !== values.get(spec.key)?.unit ? unit : undefined
  const next = typed ?? values.get(key)?.unit
  return next ? { ...spec, key, unit: next } : { ...spec, key }
}

/** A state's code as the operator reads it: "in-wb" is "West Bengal". */
export const stateNameOf = (code: string): string => findIndianState(code)?.name ?? code

/** A vocabulary key as the operator reads it: "hand_block_printed" is "Hand block printed". */
export const labelOf = (key: string): string => capitalised(key.replace(/_/g, " "))

/** Words with their first letter a capital. */
export const capitalised = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1)
