import { z } from "zod"

import { GST_RATE_CLASSES } from "../gst"
import { IsoStateCode } from "../india"
import { CRAFT_HANDLES } from "../vocab/crafts"
import { IMAGE_SOURCES, LOOM_TYPES, SHOT_TYPES } from "../vocab/index"
import {
  BUILT_IN_VALUES,
  type ListingValue,
  type ListingValues,
  type ValueField,
  type ValueKey,
} from "./values"

// The facts of one piece that Medusa's product has no place for, as the catalog module's
// product_details table keeps them (ADR 0109). The table and this schema grow together: a lesson
// that needs a fact adds its column there and its field here. A fact the operator hasn't entered
// yet is null, or the default every piece starts with, and the publish gate (./publishable) says
// what is still missing. Every value is a key of a list or the operator's own words, with a cap on
// each, since the facts route takes them from Admin. A stock nature, a making method, a material and
// a spec name a listing value (./values), built in or the store's own, so the schema is made for the
// values the store has: productDetailsFor.

/**
 * The most the operator may type in each fact, and the most rows of a list: the schema refuses
 * more, and Admin's form stops at the same numbers.
 */
export const FACT_CAPS = {
  district: 80,
  cluster: 80,
  rows: 20,
  quantity: 999,
  item: 120,
  note: 200,
  spec_value: 60,
  unit: 12,
  alt: 300,
  assorted_note: 300,
  care_text: 1000,
  licence: 200,
  credit: 200,
  photographs: 30,
} as const

/** One line of words the operator types, such as an item of what's included. */
const words = (max: number) => z.string().trim().min(1).max(max)

/** What the shopper receives: each item with how many, and what is not included. */
export const WhatsIncludedV1 = z.object({
  items: z
    .array(
      z.object({
        quantity: z.number().int().positive().max(FACT_CAPS.quantity),
        item: words(FACT_CAPS.item),
        note: words(FACT_CAPS.note).optional(),
      })
    )
    .max(FACT_CAPS.rows),
  excludes: z.array(words(FACT_CAPS.item)).max(FACT_CAPS.rows),
})
export type WhatsIncluded = z.infer<typeof WhatsIncludedV1>

/**
 * The key of a listing value the store has: a built-in value's name, or the id of one of its own. A
 * retired value counts, since the pieces that have it keep it.
 */
const keyOf = <Field extends ValueField>(values: ListingValues, field: Field) =>
  z.custom<ValueKey<Field>>(
    (key) => typeof key === "string" && values[field].has(key),
    `not a ${field} the store has`
  )

/** One spec, such as a length of 30 cm. A size needs its unit. */
const specOf = (values: ListingValues) =>
  z.object({
    key: keyOf(values, "spec"),
    value: words(FACT_CAPS.spec_value),
    unit: words(FACT_CAPS.unit).optional(),
  })
/** A spec that names a built-in value, as the seed's do. */
export const SpecV1 = specOf(BUILT_IN_VALUES)
export type Spec = z.infer<typeof SpecV1>

/**
 * One photograph's note: its alt text, what it shows, whether it is the piece itself, and who took
 * it under which licence. The alt text may be empty while the operator works, and the gate keeps
 * the piece hidden until every photograph has one. A credit shows under the photograph only when
 * its licence requires attribution, so the note says whether it does, and assumes it doesn't.
 */
export const ImageNoteV1 = z.object({
  image_id: z.string().min(1).max(64),
  alt: z.string().trim().max(FACT_CAPS.alt),
  shot_type: z.enum(SHOT_TYPES),
  is_actual_piece: z.boolean(),
  source: z.enum(IMAGE_SOURCES),
  licence: words(FACT_CAPS.licence).nullable(),
  credit: words(FACT_CAPS.credit).nullable(),
  requires_attribution: z.boolean().default(false),
})
export type ImageNote = z.infer<typeof ImageNoteV1>

const dispatchDays = z.number().int().min(0).max(365).nullable().default(null)

/** The facts that name listing values by their keys. */
type KeyedFacts = Readonly<{
  stock_nature: ValueKey<"stock_nature"> | null
  making_method: ValueKey<"making_method"> | null
  materials: readonly ValueKey<"material">[]
  specs: readonly Spec[]
}>

/** The same facts with each value in place of its key. */
type LookedUp = Readonly<{
  stock_nature: ListingValue<"stock_nature"> | null
  making_method: ListingValue<"making_method"> | null
  materials: readonly ListingValue<"material">[]
  specs: readonly Readonly<{
    spec: ListingValue<"spec">
    value: string
    unit?: string | undefined
  }>[]
}>

/**
 * Whether a piece is never paid in cash on delivery and never returned: one made to order. The
 * schema saves such a piece with both off, and Admin's facts form shows them off.
 */
export const takesNoCashOrReturns = (facts: Pick<LookedUp, "stock_nature">): boolean =>
  facts.stock_nature?.behaves_as === "made_to_order"

/**
 * Whether a piece names its loom: one woven by hand. The schema saves no loom for any other piece,
 * and Admin's form asks for one only then.
 */
export const asksForLoom = (facts: Pick<LookedUp, "making_method">): boolean =>
  facts.making_method?.behaves_as === "handwoven"

function schemaFor(values: ListingValues) {
  return (
    z
      .object({
        craft_key: z.enum(CRAFT_HANDLES).nullable().default(null),
        // Where the piece comes from: its state and its district, and the village or cluster in the
        // district when the operator knows it.
        state_code: IsoStateCode.nullable().default(null),
        district: words(FACT_CAPS.district).nullable().default(null),
        cluster: words(FACT_CAPS.cluster).nullable().default(null),
        whats_included: WhatsIncludedV1.default({ items: [], excludes: [] }),
        is_assorted: z.boolean().default(false),
        assorted_note: words(FACT_CAPS.assorted_note).nullable().default(null),
        stock_nature: keyOf(values, "stock_nature").nullable().default(null),
        dispatch_days_min: dispatchDays,
        dispatch_days_max: dispatchDays,
        cod_eligible: z.boolean().default(true),
        returnable: z.boolean().default(true),
        making_method: keyOf(values, "making_method").nullable().default(null),
        loom_type: z.enum(LOOM_TYPES).nullable().default(null),
        materials: z.array(keyOf(values, "material")).max(values.material.size).default([]),
        specs: z.array(specOf(values)).max(FACT_CAPS.rows).default([]),
        care_text: words(FACT_CAPS.care_text).nullable().default(null),
        /** Null until the operator picks one: a piece is never taxed by guess, so the gate hides it. */
        gst_rate_class: z.enum(GST_RATE_CLASSES).nullable().default(null),
        image_notes: z.array(ImageNoteV1).max(FACT_CAPS.photographs).default([]),
      })
      .refine(
        (details) =>
          details.dispatch_days_min === null ||
          details.dispatch_days_max === null ||
          details.dispatch_days_min <= details.dispatch_days_max,
        { message: "dispatch_days_min is at most dispatch_days_max", path: ["dispatch_days_min"] }
      )
      // A piece made to order takes no cash and no returns, and only a piece woven by hand keeps a
      // loom, whatever a save sends.
      .transform((details) => {
        const facts = resolveFacts(details, values)
        return {
          ...details,
          ...(takesNoCashOrReturns(facts) ? { cod_eligible: false, returnable: false } : {}),
          loom_type: asksForLoom(facts) ? details.loom_type : null,
        }
      })
  )
}

const SCHEMAS = new WeakMap<ListingValues, ReturnType<typeof schemaFor>>()

/**
 * The facts' schema for the values the store has. One set of values makes its schema once, since
 * the catalogue reads every piece's row through it.
 */
export function productDetailsFor(values: ListingValues): ReturnType<typeof schemaFor> {
  const made = SCHEMAS.get(values) ?? schemaFor(values)
  SCHEMAS.set(values, made)
  return made
}

/** The facts' schema for the built-in values alone, such as the seed's. */
export const ProductDetailsV1 = productDetailsFor(BUILT_IN_VALUES)

/** What a save may send: every field optional. */
export type ProductDetailsInput = z.input<typeof ProductDetailsV1>
/** The facts as a saved row holds them, every default filled. */
export type ProductDetails = z.output<typeof ProductDetailsV1>

/** A piece's facts with each value looked up: what it behaves as, beside its words. */
export type ResolvedFacts = Omit<ProductDetails, keyof KeyedFacts> & LookedUp

/**
 * The facts with each listing value looked up, for every reader that asks what a value behaves as.
 * A key the store doesn't know reads as no value, so the publish gate names it as missing.
 */
export function resolveFacts<Saved extends KeyedFacts>(
  details: Saved,
  values: ListingValues
): Omit<Saved, keyof KeyedFacts> & LookedUp {
  const { stock_nature: nature, making_method: method } = details
  return {
    ...details,
    stock_nature: (nature && values.stock_nature.get(nature)) ?? null,
    making_method: (method && values.making_method.get(method)) ?? null,
    materials: details.materials.flatMap((key) => values.material.get(key) ?? []),
    specs: details.specs.flatMap(({ key, value, unit }) => {
      const spec = values.spec.get(key)
      return spec ? [{ spec, value, unit }] : []
    }),
  }
}
