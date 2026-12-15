import { z } from "zod"

import { STOCK_NATURES } from "../vocab/index"
import { lintClaims } from "./claims"
import { FACT_CAPS, ProductDetailsV1, resolveFacts, type ResolvedFacts } from "./details"
import {
  BUILT_IN_VALUES,
  MATERIAL_CLAIMS,
  METHOD_KINDS,
  isOwnValue,
  listingValues,
  type OwnValue,
  type OwnValueId,
} from "./values"

// The values of the store's own (ADR 0122): what the operator may add in Admin, as the route takes
// it and as the catalog module's listing_value table keeps it, and why an addition or new words are
// refused. What a value behaves as is fixed when it is added: only its words change later.

/** The most characters in a value's words: they are one line of a piece's page. */
export const OWN_VALUE_WORDS_MAX = 40

// Characters that take no room, such as a soft hyphen from a web page, but for the two joiners that
// Indian scripts are written with.
const INVISIBLE = /(?![\u200C\u200D])\p{Cf}/gu

/** A value's words, tidied: no invisible character, one space between two words, and a letter or digit. */
export const OwnValueWords = z
  .string()
  .overwrite((text) => text.replace(INVISIBLE, "").trim().replace(/\s+/g, " "))
  .regex(/[\p{L}\p{N}]/u)
  .max(OWN_VALUE_WORDS_MAX)

/**
 * What the operator adds: the fact it is for, its words, and what it behaves as. A part that only
 * another fact's values have is dropped.
 */
export const NewValueV1 = z.discriminatedUnion("field", [
  z.object({
    field: z.literal("stock_nature"),
    words: OwnValueWords,
    behaves_as: z.enum(STOCK_NATURES),
  }),
  z.object({
    field: z.literal("making_method"),
    words: OwnValueWords,
    behaves_as: z.enum(METHOD_KINDS),
  }),
  z.object({
    field: z.literal("material"),
    words: OwnValueWords,
    claims: z.array(z.enum(MATERIAL_CLAIMS)).max(MATERIAL_CLAIMS.length).readonly(),
  }),
  z
    .object({
      field: z.literal("spec"),
      words: OwnValueWords,
      unit: z.string().trim().min(1).max(FACT_CAPS.unit).nullable(),
      is_size: z.boolean(),
    })
    .refine((spec) => !spec.is_size || spec.unit !== null, {
      message: "A size needs its unit.",
      path: ["unit"],
    }),
])
export type NewValue = z.infer<typeof NewValueV1>

/** A value as its row holds it: what the operator added, its key, and whether it is retired. */
export const OwnValueV1 = z.intersection(
  NewValueV1,
  z.object({
    key: z.custom<OwnValueId>((key) => typeof key === "string" && isOwnValue(key)),
    retired: z.boolean(),
  })
)

/** Words as the list compares them: "lost wax cast." is "Lost-wax cast". */
const comparable = (words: string) =>
  words
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim()

/** The facts of a piece that has this one value and nothing else behind its words. */
function factsOfOnly(value: NewValue): ResolvedFacts {
  const none = resolveFacts(ProductDetailsV1.parse({}), BUILT_IN_VALUES)
  const row = { key: "lval_new", retired: false } as const
  switch (value.field) {
    case "making_method":
      // The gate asks a piece woven by hand for its loom, so the method never shows without one.
      return { ...none, making_method: { ...value, ...row }, loom_type: "unknown" }
    case "material":
      return { ...none, materials: [{ ...value, ...row }] }
    // A stock nature and a spec stand behind no claim word.
    case "stock_nature":
    case "spec":
      return none
  }
}

/** The claims that a value's words make and the value doesn't stand behind, a spec's unit read with them. */
const unsupported = (value: NewValue) =>
  lintClaims(
    value.field === "spec" ? `${value.words} ${value.unit ?? ""}` : value.words,
    factsOfOnly(value)
  )

/** The same words on a value that stands behind as much as one of its fact can. */
function atItsMost(value: NewValue): NewValue {
  switch (value.field) {
    case "making_method":
      return { ...value, behaves_as: "handwoven" }
    case "material":
      return { ...value, claims: MATERIAL_CLAIMS }
    default:
      return value
  }
}

/** What else the operator can do, when another choice as the value is added would let its words stand. */
const WAY_OUT: Readonly<Record<NewValue["field"], string>> = {
  stock_nature: "Use other words.",
  making_method: "Use other words, or add it with another choice under Behaves as.",
  material: "Use other words, or add it with that claim word ticked.",
  spec: "Use other words.",
}

/**
 * Why the store can't take a value's words, as the operator's sentence, or null when it can: another
 * value of the same fact has them, retired or not, or they hold a claim word the value itself
 * doesn't stand behind. A shopper reads the words on every piece that has the value, so they keep
 * the rule a description keeps. `others` are the store's own values without this one.
 */
export function wordsProblem(value: NewValue, others: readonly OwnValue[]): string | null {
  const taken = [...listingValues(others)[value.field].values()].find(
    (other) => comparable(other.words) === comparable(value.words)
  )
  if (taken) {
    return taken.retired
      ? `"${taken.words}" is in the list already, retired. Bring it back instead.`
      : `"${taken.words}" is in the list already.`
  }
  const [claim] = unsupported(value)
  if (!claim) return null
  const wayOut =
    unsupported(atItsMost(value)).length === 0 ? WAY_OUT[value.field] : "Use other words."
  return `These words say "${claim.word}", which ${claim.reason}. ${wayOut}`
}
