import { OWN_VALUE_PREFIX, VALUE_FIELDS, type MaterialClaim } from "@artisankatha/shared"
import { model } from "@medusajs/framework/utils"

// The listing values of the store's own (ADR 0122): one row for each value the operator added in
// Admin. A piece's saved facts name a value by its row's id, so new words change no piece. A row
// holds only what its field's values mean (the shared NewValueV1), and null in the other columns:
// what a stock nature or a making method behaves as, the claim words a material stands behind, a
// spec's unit and whether it is a size. A retired value stays, for the pieces that have it.
const ListingValue = model
  .define(
    { name: "ListingValue", tableName: "listing_value" },
    {
      id: model.id({ prefix: OWN_VALUE_PREFIX }).primaryKey(),
      field: model.enum([...VALUE_FIELDS]),
      words: model.text(),
      behaves_as: model.text().nullable(),
      claims: model.json<readonly MaterialClaim[]>().nullable(),
      unit: model.text().nullable(),
      is_size: model.boolean().nullable(),
      retired: model.boolean().default(false),
    }
  )
  // The add and the change workflows refuse words another value has, whatever their case. This
  // index holds the plain form of that rule.
  .indexes([{ on: ["field", "words"], unique: true, where: "deleted_at IS NULL" }])

export default ListingValue
