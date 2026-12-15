import { z } from "zod"

import { OwnValueWords } from "../catalogue/own-values"
import type { OwnValue } from "../catalogue/values"

// The listing values' routes (ADR 0122): GET and POST /admin/listing-values, which answer the
// store's own values and add one, a NewValueV1, and POST and DELETE /admin/listing-values/:key, which change one's
// words, retire it, bring it back or delete it. What a value behaves as has no place in a change.

/** New words, or whether the value is retired. Any other key is refused, not dropped. */
export const ChangeListingValueBody = z
  .strictObject({ words: OwnValueWords, retired: z.boolean() })
  .partial()
  .refine((change) => Object.keys(change).length > 0, "names nothing to change")
export type ChangeListingValueInput = z.input<typeof ChangeListingValueBody>
export type ChangeListingValueOutput = z.output<typeof ChangeListingValueBody>

/** A value of the store's own, with how many pieces have it. One that a piece has can't be deleted. */
export type ListingValueDTO = OwnValue & Readonly<{ pieces: number }>

export type ListingValuesDTO = Readonly<{ values: readonly ListingValueDTO[] }>
export type ListingValueAnswer = Readonly<{ value: OwnValue }>
/** A delete's answer, shaped as Medusa's own. */
export type ListingValueDeleted = Readonly<{
  id: string
  object: "listing_value"
  deleted: true
}>
