// The item types the seed makes: Medusa's product types, each with the SKU code a piece's SKU
// takes, and the plural a listing of one type counts, "9 diaries", in its metadata
// ({ "v": 1, "sku_code": "SAR", "plural": "sarees" }). The first fourteen have pieces in the old
// store's catalogue. The other eight have none, and wait for the operator's own pieces.
export const ITEM_TYPES = [
  { value: "Saree", sku_code: "SAR", plural: "sarees" },
  { value: "Diary", sku_code: "DIA", plural: "diaries" },
  { value: "Spectacle case", sku_code: "SPC", plural: "spectacle cases" },
  { value: "Basket", sku_code: "BSK", plural: "baskets" },
  { value: "Tray", sku_code: "TRY", plural: "trays" },
  { value: "Figurine", sku_code: "FIG", plural: "figurines" },
  { value: "Jewellery set", sku_code: "JWL", plural: "jewellery sets" },
  { value: "Hand fan", sku_code: "FAN", plural: "hand fans" },
  { value: "Mask", sku_code: "MSK", plural: "masks" },
  { value: "Wall hanging", sku_code: "WAL", plural: "wall hangings" },
  { value: "Bedspread", sku_code: "BED", plural: "bedspreads" },
  { value: "Teapot", sku_code: "TPT", plural: "teapots" },
  { value: "Utensil", sku_code: "UTN", plural: "utensils" },
  { value: "Hat", sku_code: "HAT", plural: "hats" },
  { value: "Stole", sku_code: "STL", plural: "stoles" },
  { value: "Cushion cover", sku_code: "CUS", plural: "cushion covers" },
  { value: "Throw", sku_code: "THR", plural: "throws" },
  { value: "Mat", sku_code: "MAT", plural: "mats" },
  { value: "Bag", sku_code: "BAG", plural: "bags" },
  { value: "Necklace", sku_code: "NCK", plural: "necklaces" },
  { value: "Earrings", sku_code: "EAR", plural: "earrings" },
  { value: "Painting", sku_code: "PNT", plural: "paintings" },
] as const

export type ItemTypeValue = (typeof ITEM_TYPES)[number]["value"]

/** Every item type's name, as catalogue.json's schema takes them. */
export const ITEM_TYPE_VALUES = ITEM_TYPES.map((type) => type.value) as [
  ItemTypeValue,
  ...ItemTypeValue[],
]
