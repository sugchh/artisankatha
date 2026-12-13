import { z } from "zod"

import { STOCK_NATURES, type StockNature } from "../vocab/index"

// The facts of one piece that Medusa's product has no place for, as the catalog module's
// product_details table keeps them (ADR 0109). The table and this schema grow together: a lesson
// that needs a fact adds its column there and its field here. A fact the operator hasn't entered
// yet is null, or the default every piece starts with.

const dispatchDays = z.number().int().min(0).max(365).nullable().default(null)

/**
 * Whether a piece is never paid in cash on delivery and never returned: one made to order. The
 * schema saves such a piece with both off, and Admin's facts form shows them off.
 */
export const takesNoCashOrReturns = (details: { stock_nature: StockNature | null }): boolean =>
  details.stock_nature === "made_to_order"

export const ProductDetailsV1 = z
  .object({
    stock_nature: z.enum(STOCK_NATURES).nullable().default(null),
    dispatch_days_min: dispatchDays,
    dispatch_days_max: dispatchDays,
    cod_eligible: z.boolean().default(true),
    returnable: z.boolean().default(true),
  })
  .refine(
    (details) =>
      details.dispatch_days_min === null ||
      details.dispatch_days_max === null ||
      details.dispatch_days_min <= details.dispatch_days_max,
    { message: "dispatch_days_min is at most dispatch_days_max", path: ["dispatch_days_min"] }
  )
  // A piece made to order takes no cash and no returns, whatever a save sends.
  .transform((details) =>
    takesNoCashOrReturns(details) ? { ...details, cod_eligible: false, returnable: false } : details
  )

/** What a save may send: every field optional. */
export type ProductDetailsInput = z.input<typeof ProductDetailsV1>
/** The facts as a saved row holds them, every default filled. */
export type ProductDetails = z.output<typeof ProductDetailsV1>
