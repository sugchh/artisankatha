// The store's four categories, one level deep, as the old store names them. The item type is the
// second level, through the shop's facet. Which category a piece sits in is written for each piece
// in catalogue.json. The seed makes each one once, by its handle.
export const CATEGORIES = [
  { handle: "textiles", name: "Textiles" },
  { handle: "home-and-living", name: "Home and living" },
  { handle: "jewellery", name: "Jewellery" },
  { handle: "art", name: "Art" },
] as const

export type CategoryHandle = (typeof CATEGORIES)[number]["handle"]

/** Every category's handle, as catalogue.json's schema takes them. */
export const CATEGORY_HANDLES = CATEGORIES.map((category) => category.handle) as [
  CategoryHandle,
  ...CategoryHandle[],
]
