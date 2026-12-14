// The item types the seed makes: Medusa's product types, each with the SKU code a piece's SKU
// takes in its metadata ({ "v": 1, "sku_code": "SAR" }). The first fourteen have pieces in the
// old store's catalogue. The other eight have none, and wait for the operator's own pieces.
export const ITEM_TYPES = [
  { value: "Saree", sku_code: "SAR" },
  { value: "Diary", sku_code: "DIA" },
  { value: "Spectacle case", sku_code: "SPC" },
  { value: "Basket", sku_code: "BSK" },
  { value: "Tray", sku_code: "TRY" },
  { value: "Figurine", sku_code: "FIG" },
  { value: "Jewellery set", sku_code: "JWL" },
  { value: "Hand fan", sku_code: "FAN" },
  { value: "Mask", sku_code: "MSK" },
  { value: "Wall hanging", sku_code: "WAL" },
  { value: "Bedspread", sku_code: "BED" },
  { value: "Teapot", sku_code: "TPT" },
  { value: "Utensil", sku_code: "UTN" },
  { value: "Hat", sku_code: "HAT" },
  { value: "Stole", sku_code: "STL" },
  { value: "Cushion cover", sku_code: "CUS" },
  { value: "Throw", sku_code: "THR" },
  { value: "Mat", sku_code: "MAT" },
  { value: "Bag", sku_code: "BAG" },
  { value: "Necklace", sku_code: "NCK" },
  { value: "Earrings", sku_code: "EAR" },
  { value: "Painting", sku_code: "PNT" },
] as const

export type ItemTypeValue = (typeof ITEM_TYPES)[number]["value"]

/** Every item type's name, as catalogue.json's schema takes them. */
export const ITEM_TYPE_VALUES = ITEM_TYPES.map((type) => type.value) as [
  ItemTypeValue,
  ...ItemTypeValue[],
]
