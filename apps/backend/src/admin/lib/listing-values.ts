import {
  BUILT_IN_VALUES,
  ChangeListingValueBody,
  MATERIAL_CLAIMS,
  METHOD_KINDS,
  NewValueV1,
  STOCK_NATURES,
  wordsProblem,
  type MaterialClaim,
  type MethodKind,
  type NewValue,
  type OwnValue,
  type StockNature,
  type ValueField,
} from "@artisankatha/shared"

import { capitalised, labelOf } from "./listing-form"

// What Admin's Listing values page says and posts (ADR 0122): each fact's words, what a value
// behaves as in the operator's words, and what to fix before a value is sent. The rules are the
// shared package's, which the route keeps too.

/** The page's words for each fact that has a list: `fixed` says what can't change later. */
export const FIELDS: Readonly<
  Record<ValueField, Readonly<{ title: string; one: string; example: string; fixed: string }>>
> = {
  stock_nature: {
    title: "Stock natures",
    one: "stock nature",
    example: "A shopper reads it beside the stock line, such as Seasonal batch.",
    fixed: "You can change its words later. What it behaves as stays as you choose it here.",
  },
  making_method: {
    title: "Making methods",
    one: "making method",
    example: "A shopper reads it in the piece's facts, such as Block printed.",
    fixed: "You can change its words later. What it behaves as stays as you choose it here.",
  },
  material: {
    title: "Materials",
    one: "material",
    example: "As it reads inside a sentence, so with a small first letter: shola pith.",
    fixed: "You can change its words later. Its claim words stay as you tick them here.",
  },
  spec: {
    title: "Specs",
    one: "spec",
    example: "The name of the measure or detail, such as Depth. Each piece has its own value.",
    fixed:
      "You can change its words later. Its unit, and whether it is a size, stay as you set them here.",
  },
}

/** What a value may behave as, as the form offers it: its name, and what follows from it. */
export type Behaviour<Kind extends string> = Readonly<{
  kind: Kind
  label: string
  description: string
}>

const NATURE_EFFECTS: Readonly<Record<StockNature, string>> = {
  one_of_a_kind: "At most one in stock. The page says the piece in the photos is the one you get.",
  small_batch: "The page counts what is left once five or fewer are.",
  made_to_order: "Needs its dispatch days. Takes no cash on delivery and no returns.",
}

const METHOD_WORDS: Readonly<Record<MethodKind, Readonly<{ label: string; description: string }>>> =
  {
    handwoven: {
      label: "Woven by hand on a loom",
      description:
        "Asks for the loom. Once it is filled in, the description may say handmade, handwoven and handloom.",
    },
    by_hand: {
      label: "Made by hand another way",
      description: "The description may say handmade.",
    },
    not_by_hand: {
      label: "Not made by hand",
      description: "The description may not say handmade.",
    },
  }

export const NATURES: readonly Behaviour<StockNature>[] = STOCK_NATURES.map((kind) => ({
  kind,
  label: labelOf(kind),
  description: NATURE_EFFECTS[kind],
}))
export const METHODS: readonly Behaviour<MethodKind>[] = METHOD_KINDS.map((kind) => ({
  kind,
  ...METHOD_WORDS[kind],
}))
export const CLAIMS: readonly Readonly<{ claim: MaterialClaim; label: string }>[] =
  MATERIAL_CLAIMS.map((claim) => ({ claim, label: labelOf(claim) }))

/** The built-in values of a fact, as one line: "One of a kind, Small batch, Made to order". */
export const builtInWords = (field: ValueField): string =>
  [...BUILT_IN_VALUES[field].values()].map((value) => capitalised(value.words)).join(", ")

/** What a value behaves as, as its row says it. */
export function behaviourOf(value: OwnValue): string {
  switch (value.field) {
    case "stock_nature":
      return `Behaves as ${labelOf(value.behaves_as).toLowerCase()}`
    case "making_method":
      return METHOD_WORDS[value.behaves_as].label
    case "material":
      return value.claims.length === 0
        ? "Supports no claim word"
        : `Supports the ${value.claims.length === 1 ? "word" : "words"} ${value.claims.map((claim) => labelOf(claim).toLowerCase()).join(", ")}`
    case "spec":
      return [value.is_size ? "A size" : "Not a size", value.unit && `in ${value.unit}`]
        .filter(Boolean)
        .join(", ")
  }
}

/** How many pieces have a value: "On 2 pieces". */
export const onPieces = (count: number): string =>
  count === 0 ? "On no piece" : `On ${count} ${count === 1 ? "piece" : "pieces"}`

/** The form for a value to add, before its fact's own parts are read out of it. */
export type Draft = Readonly<{
  words: string
  behaves_as: string | null
  claims: readonly MaterialClaim[]
  unit: string
  is_size: boolean
}>
export const BLANK: Draft = { words: "", behaves_as: null, claims: [], unit: "", is_size: false }

export type DraftProblems = Readonly<Partial<Record<"words" | "behaves_as" | "unit", string>>>

const MISSING: Readonly<Required<DraftProblems>> = {
  words: "Type its words.",
  behaves_as: "Choose one.",
  unit: "A size needs its unit. Type it, such as cm.",
}

/** The value a draft makes, or what to fix first, by the field it is under. */
export function valueOf(
  field: ValueField,
  draft: Draft,
  others: readonly OwnValue[]
): { value: NewValue } | { problems: DraftProblems } {
  const unit = draft.unit.trim()
  const parsed = NewValueV1.safeParse({ ...draft, field, unit: unit === "" ? null : unit })
  if (!parsed.success) {
    const named = parsed.error.issues.map((issue) => issue.path[0])
    const problems = Object.entries(MISSING).filter(([part]) => named.includes(part))
    return { problems: Object.fromEntries(problems) }
  }
  const words = wordsProblem(parsed.data, others)
  return words ? { problems: { words } } : { value: parsed.data }
}

/** What to fix in a value's new words, or undefined when the store would take them. */
export function renameProblem(
  value: OwnValue,
  words: string,
  all: readonly OwnValue[]
): string | undefined {
  const tidied = ChangeListingValueBody.safeParse({ words }).data?.words
  if (tidied === undefined) return MISSING.words
  const others = all.filter((other) => other.key !== value.key)
  return wordsProblem({ ...value, words: tidied }, others) ?? undefined
}
