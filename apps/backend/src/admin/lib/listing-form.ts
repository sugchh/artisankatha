import {
  ProductDetailsV1,
  type ProductDetails,
  type ProductDetailsBodyInput,
  type ProductDetailsDTO,
  type ProductDetailsVariantDTO,
} from "@artisankatha/shared"

// The facts form's state and what a save posts (ADR 0113): the facts as the shared schema shapes
// them, and the SKU field of each variant. Every rule stays in the shared schema, which the route
// checks a save against. The form reads the same schema before a save only to say beside a field
// what to fix, in the operator's words.

export type ListingForm = {
  details: ProductDetails
  /** The SKU field of each variant, by variant id. */
  skus: Record<string, string>
}

export type VariantSkuState = Pick<ProductDetailsVariantDTO, "id" | "sku">

/** The form a piece opens as: its saved facts, or the schema's defaults before the first save. */
export function formOf(dto: ProductDetailsDTO): ListingForm {
  return {
    details: dto.details ?? ProductDetailsV1.parse({}),
    skus: Object.fromEntries(dto.variants.map((variant) => [variant.id, variant.sku ?? ""])),
  }
}

/** What a save posts: the facts, and each SKU the operator typed that differs from its variant's. */
export function bodyOf(
  form: ListingForm,
  variants: readonly VariantSkuState[]
): ProductDetailsBodyInput {
  return {
    details: form.details,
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
export function problemsOf(details: ProductDetails): Problems {
  const parsed = ProductDetailsV1.safeParse(details)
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

/** The widget's rows: every fact, always, in the form's order, and NOT_SAVED before a save. */
export function summaryOf(details: ProductDetails | null): readonly SummaryRow[] {
  return [
    {
      label: "Stock nature",
      value: details?.stock_nature ? labelOf(details.stock_nature) : NOT_SAVED,
    },
    { label: "Dispatch days", value: details ? dispatchDaysOf(details) : NOT_SAVED },
    { label: "Cash on delivery", value: details ? yesOrNo(details.cod_eligible) : NOT_SAVED },
    { label: "Returnable", value: details ? yesOrNo(details.returnable) : NOT_SAVED },
  ]
}

/** A vocabulary key as the operator reads it: "hand_block_printed" is "Hand block printed". */
export function labelOf(key: string): string {
  const words = key.replace(/_/g, " ")
  return words.charAt(0).toUpperCase() + words.slice(1)
}
