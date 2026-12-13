import { z } from "zod"

// What the store keeps in a Medusa record's metadata, each with a version, so a later shape can
// read an earlier one. An item type's SKU code is the TYPE part of a piece's SKU, three upper-case
// letters, typed in Admin's product type metadata as { "v": 1, "sku_code": "FAN" }.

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
