import { z } from "zod"

// What the store keeps in a Medusa record's metadata, each with a version, so a later shape can
// read an earlier one: an item type's SKU code, and an arrival batch's day. An item type's SKU
// code is the TYPE part of a piece's SKU, three upper-case letters, typed in Admin's product type
// metadata as { "v": 1, "sku_code": "FAN" }.

/** The item type part of a SKU: three upper-case letters, such as FAN or SAR. */
export const TYPE_SKU_CODE = /^[A-Z]{3}$/

export const TypeMetaV1 = z.object({
  v: z.literal(1),
  sku_code: z.string().regex(TYPE_SKU_CODE, "three upper-case letters"),
})
export type TypeMeta = z.infer<typeof TypeMetaV1>

/** An item type's metadata, or undefined when it holds no well-formed SKU code. */
export function readTypeMeta(metadata: unknown): TypeMeta | undefined {
  const parsed = TypeMetaV1.safeParse(metadata)
  return parsed.success ? parsed.data : undefined
}

/**
 * An arrival batch: a Medusa collection whose metadata says the day its pieces arrived, read in
 * IST, and an optional note on the batch, as { "v": 1, "arrived_on": "2026-09-25" }. A piece's
 * "Arrived 25 Sept" badge and the home's plate read it.
 */
export const ArrivalBatchV1 = z.object({
  v: z.literal(1),
  arrived_on: z.iso.date(),
  note: z.string().max(120).optional(),
})
export type ArrivalBatch = z.infer<typeof ArrivalBatchV1>

/** A collection's metadata as an arrival batch, or undefined when it holds no well-formed day. */
export function readArrivalBatch(metadata: unknown): ArrivalBatch | undefined {
  const parsed = ArrivalBatchV1.safeParse(metadata)
  return parsed.success ? parsed.data : undefined
}
