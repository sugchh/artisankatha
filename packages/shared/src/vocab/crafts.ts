import type { IndianState } from "../india"
import { foldAccents } from "../slug"

// The crafts the store sells, one entry each, reviewed in a pull request and never typed in Admin.
// A piece's craft_key is a craft's handle, and so is its page's address. Each craft has the name a
// shopper reads, the other spellings shoppers and suppliers use, its name in its own script, the
// code that starts the SKU of every piece of that craft, as in PATT-FAN-007, and the places its
// tradition is at home. A search finds a craft by any of its names, so no two crafts may share one:
// the unit test proves it with findCraftClashes. No list here needs zod, so the storefront can read
// a craft's name without the schema library: the types and the unit test check an entry.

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
  /**
   * The other spellings a shopper or a supplier uses: "Dhokra" for Dokra. A search finds the craft
   * by each.
   */
  aliases: readonly string[]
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
    aliases: ["Katha", "Kantha-style embroidery", "Nakshi kantha"],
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
    aliases: ["Dhokra", "Dokra-style metalwork"],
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
    aliases: ["Babui", "Sabai grass", "Natural-fibre basketry"],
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
    aliases: ["Patachitra", "Pata chitra", "Patta chitra"],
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
    aliases: ["Chhau masks", "Chhau-style masks", "Chhau-style mask making"],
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

/**
 * A spelling folded for comparison: its accents taken off, in lower case, with every run of
 * punctuation or space made one space. So "Pata-Chitra" and "pata chitra" meet, and "Kāntha" and
 * "kantha". The marks of an Indic script's letters, such as its vowel signs, are part of the word
 * and stay, so a native name folds whole: "কাঁথা" stays "কাঁথা". The registry and the catalogue's
 * search fold with this one function.
 */
export function normalizeTerm(term: string): string {
  return foldAccents(term)
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim()
    .normalize("NFC")
}

/** Every craft's handle, name and other spellings, folded, each leading to its craft. */
export function craftTerms(crafts: readonly Craft[] = CRAFTS): ReadonlyMap<string, Craft> {
  return new Map(
    crafts.flatMap((craft) =>
      [craft.handle, craft.name, ...craft.aliases].map((term) => [normalizeTerm(term), craft])
    )
  )
}

/**
 * The craft that a handle, a name or another spelling names, however it is typed; none otherwise.
 */
export function findCraft(term: string, crafts: readonly Craft[] = CRAFTS): Craft | undefined {
  return craftTerms(crafts).get(normalizeTerm(term))
}

/**
 * Every clash among the crafts, one sentence each that names the term and both crafts, so the unit
 * test on CRAFTS says what to fix: a name or another spelling that two crafts share, a SKU code or
 * a handle used twice. Empty when there is none.
 */
export function findCraftClashes(crafts: readonly Craft[]): string[] {
  const clashes: string[] = []
  const terms = new Map<string, { craft: Craft; role: string }>()
  for (const craft of crafts) {
    const owned = [
      { term: craft.name, role: `the name of ${craft.name}` },
      ...craft.aliases.map((alias) => ({ term: alias, role: `an alias of ${craft.name}` })),
    ]
    for (const { term, role } of owned) {
      const key = normalizeTerm(term)
      const earlier = terms.get(key)
      if (!earlier) terms.set(key, { craft, role })
      else if (earlier.craft !== craft) clashes.push(`"${key}" is ${earlier.role} and ${role}`)
    }
  }
  const repeated = (label: string, valueOf: (craft: Craft) => string) => {
    const seen = new Map<string, Craft>()
    for (const craft of crafts) {
      const value = valueOf(craft)
      const earlier = seen.get(value)
      if (earlier) clashes.push(`${label} "${value}" belongs to ${earlier.name} and ${craft.name}`)
      else seen.set(value, craft)
    }
  }
  repeated("SKU code", (craft) => craft.sku_code)
  repeated("handle", (craft) => craft.handle)
  return clashes
}

/** A shorter term is close to too many words to be a misspelt craft. */
const SUGGESTION_MIN = 3
/** How many letters a misspelt term may have wrong, missing or extra. */
const SUGGESTION_MAX_EDITS = 2

/**
 * The craft a misspelt search probably meant, by its name: the one whose name or other spelling the
 * term begins, or else is nearest to, within two edits. Null when the term already names a craft or
 * is close to none, so the store suggests only what it can stand behind.
 */
export function suggestCraft(term: string, crafts: readonly Craft[] = CRAFTS): string | null {
  const wanted = normalizeTerm(term)
  const terms = craftTerms(crafts)
  if (wanted.length < SUGGESTION_MIN || terms.has(wanted)) return null
  let best: { craft: Craft; edits: number } | undefined
  for (const [candidate, craft] of terms) {
    const edits = candidate.startsWith(wanted) ? 0 : editDistance(wanted, candidate)
    if (edits <= SUGGESTION_MAX_EDITS && (!best || edits < best.edits)) best = { craft, edits }
  }
  return best?.craft.name ?? null
}

/** The fewest letters to change, add or take away to turn one word into the other (Levenshtein). */
function editDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index)
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i]
    for (let j = 1; j <= b.length; j += 1) {
      const changed = (previous[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1)
      current[j] = Math.min((previous[j] ?? 0) + 1, (current[j - 1] ?? 0) + 1, changed)
    }
    previous = current
  }
  return previous[b.length] ?? 0
}
