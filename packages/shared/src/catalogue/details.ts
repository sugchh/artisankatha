import { z } from "zod"

import { GST_RATE_CLASSES } from "../gst"
import { IsoStateCode } from "../india"
import { CRAFT_HANDLES } from "../vocab/crafts"
import {
  IMAGE_SOURCES,
  LOOM_TYPES,
  MAKING_METHODS,
  MATERIAL_KEYS,
  SHOT_TYPES,
  SPEC_KEYS,
  STOCK_NATURES,
  type MakingMethod,
  type StockNature,
} from "../vocab/index"

// The facts of one piece that Medusa's product has no place for, as the catalog module's
// product_details table keeps them (ADR 0109). The table and this schema grow together: a lesson
// that needs a fact adds its column there and its field here. A fact the operator hasn't entered
// yet is null, or the default every piece starts with, and the publish gate (./publishable) says
// what is still missing. Every value is a key of a fixed list or the operator's own words, with a
// cap on each, since the facts route takes them from Admin.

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

/** One spec, such as a length of 30 cm. A size needs its unit. */
export const SpecV1 = z.object({
  key: z.enum(SPEC_KEYS),
  value: words(FACT_CAPS.spec_value),
  unit: words(FACT_CAPS.unit).optional(),
})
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

/**
 * Whether a piece is never paid in cash on delivery and never returned: one made to order. The
 * schema saves such a piece with both off, and Admin's facts form shows them off.
 */
export const takesNoCashOrReturns = (details: { stock_nature: StockNature | null }): boolean =>
  details.stock_nature === "made_to_order"

/**
 * Whether a piece names its loom: one handwoven. The schema saves no loom for any other piece, and
 * Admin's form asks for one only then.
 */
export const asksForLoom = (details: { making_method: MakingMethod | null }): boolean =>
  details.making_method === "handwoven"

export const ProductDetailsV1 = z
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
    stock_nature: z.enum(STOCK_NATURES).nullable().default(null),
    dispatch_days_min: dispatchDays,
    dispatch_days_max: dispatchDays,
    cod_eligible: z.boolean().default(true),
    returnable: z.boolean().default(true),
    making_method: z.enum(MAKING_METHODS).nullable().default(null),
    loom_type: z.enum(LOOM_TYPES).nullable().default(null),
    materials: z.array(z.enum(MATERIAL_KEYS)).max(MATERIAL_KEYS.length).default([]),
    specs: z.array(SpecV1).max(FACT_CAPS.rows).default([]),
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
  // A piece made to order takes no cash and no returns, and only a handwoven piece keeps a loom,
  // whatever a save sends.
  .transform((details) => ({
    ...details,
    ...(takesNoCashOrReturns(details) ? { cod_eligible: false, returnable: false } : {}),
    loom_type: asksForLoom(details) ? details.loom_type : null,
  }))

/** What a save may send: every field optional. */
export type ProductDetailsInput = z.input<typeof ProductDetailsV1>
/** The facts as a saved row holds them, every default filled. */
export type ProductDetails = z.output<typeof ProductDetailsV1>
