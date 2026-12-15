import type { IndianState } from "../india"

// The crafts the store sells, one entry each, reviewed in a pull request and never typed in Admin.
// A piece's craft_key is a craft's handle, and so is its page's address. Each craft has the name a
// shopper reads, its name in its own script, the code that starts the SKU of every piece of that
// craft, as in PATT-FAN-007, and the places its tradition is at home. A craft's other spellings
// come with the search (slice 42). No list here needs zod, so the storefront can read a craft's
// name without the schema library: the types and the unit test check an entry.

/** The craft part of a SKU: 3 to 10 upper-case letters, such as PATT or KANTHA. */
export const CRAFT_SKU_CODE = /^[A-Z]{3,10}$/

/** The page that records a tradition in a district, and the day it was read. */
export type CraftSource = Readonly<{
  title: string
  publisher: string
  url: `https://${string}`
  accessed_on: string
}>

/**
 * A state a craft's tradition is at home in, and the district it is recorded in. The district is
 * the store's own claim about the tradition, never a piece's fact, so it always has its source: a
 * place with no source names its state alone.
 */
export type CraftPlace = Readonly<{ state_code: IndianState["code"] }> &
  Readonly<{ district: string; source: CraftSource } | { district: null; source: null }>

export type Craft = Readonly<{
  /** The value of a piece's craft_key, lower-case words joined by hyphens. */
  handle: string
  name: string
  sku_code: string
  /** The craft's name in its own script, which its page shows beside the name. */
  native_name: string
  /** The language of the native name, for the `lang` attribute. */
  native_lang: string
  /** Each home state once, the one the crafts page names first. */
  places: readonly [CraftPlace, ...CraftPlace[]]
}>

/** A craft's name in Bengali script. */
const bengali = (native_name: string) => ({ native_name, native_lang: "bn" })

/** A district of West Bengal, with the page that records the tradition there. */
const inWestBengal = (
  district: string,
  title: string,
  publisher: string,
  url: CraftSource["url"]
): CraftPlace => ({
  state_code: "in-wb",
  district,
  source: { title, publisher, url, accessed_on: "2026-09-28" },
})

/** The five crafts the owner approved for the store, in the order Admin lists them. */
export const CRAFTS = [
  {
    handle: "kantha",
    name: "Kantha",
    sku_code: "KANTHA",
    ...bengali("কাঁথা"),
    places: [
      inWestBengal(
        "Birbhum",
        "Nakshi Kantha",
        "One District One Product, National Portal of India",
        "https://www.india.gov.in/explore-india/odop/details/nakshi-kantha"
      ),
    ],
  },
  {
    handle: "dokra",
    name: "Dokra",
    sku_code: "DOKRA",
    ...bengali("ডোকরা"),
    places: [
      inWestBengal(
        "Bankura",
        "Handicrafts",
        "Bankura District Administration, Government of West Bengal",
        "https://bankura.gov.in/handicrafts/"
      ),
    ],
  },
  {
    handle: "sabai",
    name: "Sabai",
    sku_code: "SABAI",
    ...bengali("সাবাই"),
    places: [
      inWestBengal(
        "Jhargram",
        "Sabai grass-based handicraft",
        "One District One Product, National Portal of India",
        "https://www.india.gov.in/explore-india/odop/details/sabai-grass-based-handicraft"
      ),
    ],
  },
  {
    handle: "pattachitra",
    name: "Pattachitra",
    sku_code: "PATT",
    ...bengali("পটচিত্র"),
    places: [
      inWestBengal(
        "Paschim Medinipur",
        "Bengal Patachitra, application 564",
        "Intellectual Property India",
        "https://search.ipindia.gov.in/GIRPublicSearch/Application/Details/564"
      ),
      // No source the store holds names a district of Odisha.
      { state_code: "in-od", district: null, source: null },
    ],
  },
  {
    handle: "chhau-mask-making",
    name: "Chhau mask making",
    sku_code: "CHHAU",
    ...bengali("ছৌ মুখোশ"),
    places: [
      inWestBengal(
        "Purulia",
        "Charidah",
        "Purulia District Administration, Government of West Bengal",
        "https://purulia.gov.in/tourist-place/charidah/"
      ),
    ],
  },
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
