import {
  GST_RATE_CLASSES,
  LOOM_TYPES,
  MAKING_METHODS,
  OWN_VALUE_PREFIX,
  ProductDetailsV1,
  STOCK_NATURES,
  type ProductDetails,
} from "@artisankatha/shared"
import type { InferTypeOf } from "@medusajs/framework/types"
import { model } from "@medusajs/framework/utils"

// A piece's facts that Medusa's product has no place for: one row for each piece, joined to the
// product by the link in src/links/product-details.ts (ADR 0109). The row keeps the product's id
// as well, so a route finds the row with one read, and Postgres keeps one live row for each
// piece. Each column follows a field of the shared ProductDetailsV1, and takes the schema's
// default, so a row written without a value starts where the schema starts, and a row saved
// before a column came reads its default. The craft and the state are text: the shared schema holds
// each list, so a new craft needs no migration. The stock nature and the making method are text too,
// since either may name a value of the store's own (ADR 0122). A list of the operator's words is JSON.
const DEFAULTS = ProductDetailsV1.parse({})

/** The rule that a column holds one of these keys, or the id of a listing value's row, or nothing. */
const namesAValue = (column: string, keys: readonly string[]) =>
  `${column} IN (${keys.map((key) => `'${key}'`).join(", ")}) OR starts_with(${column}, '${OWN_VALUE_PREFIX}_')`

const ProductDetails = model
  .define(
    { name: "ProductDetails", tableName: "product_details" },
    {
      id: model.id({ prefix: "pdet" }).primaryKey(),
      product_id: model.text(),
      craft_key: model.text().nullable(),
      state_code: model.text().nullable(),
      district: model.text().nullable(),
      cluster: model.text().nullable(),
      whats_included: model
        .json<ProductDetails["whats_included"]>()
        .default(DEFAULTS.whats_included),
      is_assorted: model.boolean().default(DEFAULTS.is_assorted),
      assorted_note: model.text().nullable(),
      stock_nature: model.text().nullable(),
      dispatch_days_min: model.number().nullable(),
      dispatch_days_max: model.number().nullable(),
      cod_eligible: model.boolean().default(DEFAULTS.cod_eligible),
      returnable: model.boolean().default(DEFAULTS.returnable),
      making_method: model.text().nullable(),
      loom_type: model.enum([...LOOM_TYPES]).nullable(),
      materials: model.json<ProductDetails["materials"]>().default(DEFAULTS.materials),
      specs: model.json<ProductDetails["specs"]>().default(DEFAULTS.specs),
      care_text: model.text().nullable(),
      gst_rate_class: model.enum([...GST_RATE_CLASSES]).nullable(),
      image_notes: model.json<ProductDetails["image_notes"]>().default(DEFAULTS.image_notes),
    }
  )
  .indexes([{ on: ["product_id"], unique: true, where: "deleted_at IS NULL" }])
  .checks([
    {
      name: "product_details_stock_nature_check",
      expression: (columns) => namesAValue(columns.stock_nature, STOCK_NATURES),
    },
    {
      name: "product_details_making_method_check",
      expression: (columns) => namesAValue(columns.making_method, MAKING_METHODS),
    },
    // The schema turns cash and returns off for a piece made to order, and for one whose own stock
    // nature behaves so. The table holds the rule for the built-in one, since the cash check trusts
    // the column; what an own value behaves as is in another table, which a check can't read.
    {
      name: "product_details_made_to_order_check",
      expression: (columns) =>
        `NOT (${columns.stock_nature} = 'made_to_order' AND (${columns.cod_eligible} OR ${columns.returnable}))`,
    },
  ])

export default ProductDetails

// Every column but the row's own has a field in the shared schema, and every field a column: a
// fact added to one and not the other fails the typecheck. Medusa's inferred row also holds a raw_
// copy of each number column.
type FactColumns = Exclude<
  keyof InferTypeOf<typeof ProductDetails>,
  "id" | "product_id" | "created_at" | "updated_at" | "deleted_at" | `raw_${string}`
>
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false
export const COLUMNS_FOLLOW_THE_SCHEMA: Same<FactColumns, keyof ProductDetails> = true
