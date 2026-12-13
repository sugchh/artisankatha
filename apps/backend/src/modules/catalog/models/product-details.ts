import { ProductDetailsV1, STOCK_NATURES, type ProductDetails } from "@artisankatha/shared"
import type { InferTypeOf } from "@medusajs/framework/types"
import { model } from "@medusajs/framework/utils"

// A piece's facts that Medusa's product has no place for: one row for each piece, joined to the
// product by the link in src/links/product-details.ts (ADR 0109). The row keeps the product's id
// as well, so a route finds the row with one read, and Postgres keeps one live row for each
// piece. Each column follows a field of the shared ProductDetailsV1, and takes the schema's
// default, so a row written without a value starts where the schema starts.
const DEFAULTS = ProductDetailsV1.parse({})

const ProductDetails = model
  .define(
    { name: "ProductDetails", tableName: "product_details" },
    {
      id: model.id({ prefix: "pdet" }).primaryKey(),
      product_id: model.text(),
      stock_nature: model.enum([...STOCK_NATURES]).nullable(),
      dispatch_days_min: model.number().nullable(),
      dispatch_days_max: model.number().nullable(),
      cod_eligible: model.boolean().default(DEFAULTS.cod_eligible),
      returnable: model.boolean().default(DEFAULTS.returnable),
    }
  )
  .indexes([{ on: ["product_id"], unique: true, where: "deleted_at IS NULL" }])
  // The schema turns cash and returns off for a piece made to order. The table holds the same
  // rule, since the cash check trusts the column.
  .checks([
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
