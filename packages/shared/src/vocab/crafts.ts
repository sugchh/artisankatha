// The crafts the store sells, one entry each, reviewed in a pull request and never typed in Admin.
// A piece's craft_key is a craft's handle. Each craft has the name a shopper reads and the code
// that starts the SKU of every piece of that craft, as in PATT-FAN-007. Its places, its other
// spellings and its page come with the craft pages (slice 41). No list here needs zod, so the
// storefront can read a craft's name without the schema library.

/** The craft part of a SKU: 3 to 10 upper-case letters, such as PATT or KANTHA. */
export const CRAFT_SKU_CODE = /^[A-Z]{3,10}$/

export type Craft = Readonly<{
  /** The value of a piece's craft_key, lower-case words joined by hyphens. */
  handle: string
  name: string
  sku_code: string
}>

/** The five crafts the owner approved for the store, in the order Admin lists them. */
export const CRAFTS = [
  { handle: "kantha", name: "Kantha", sku_code: "KANTHA" },
  { handle: "dokra", name: "Dokra", sku_code: "DOKRA" },
  { handle: "sabai", name: "Sabai", sku_code: "SABAI" },
  { handle: "pattachitra", name: "Pattachitra", sku_code: "PATT" },
  { handle: "chhau-mask-making", name: "Chhau mask making", sku_code: "CHHAU" },
] as const satisfies readonly Craft[]

export type CraftHandle = (typeof CRAFTS)[number]["handle"]

/** Every craft's handle: the values a craft_key may hold. */
export const CRAFT_HANDLES = CRAFTS.map((craft) => craft.handle) as [CraftHandle, ...CraftHandle[]]

/** The craft with this handle, or undefined for a handle no craft has. */
export function craftByHandle(handle: CraftHandle): Craft
export function craftByHandle(handle: string): Craft | undefined
export function craftByHandle(handle: string): Craft | undefined {
  return CRAFTS.find((craft) => craft.handle === handle)
}
