import {
  MAKING_METHODS,
  MATERIAL_KEYS,
  SIZE_SPEC_KEYS,
  SPEC_KEYS,
  STOCK_NATURES,
  type MakingMethod,
  type MaterialKey,
  type SpecKey,
  type StockNature,
} from "../vocab/index"

// The listing values (ADR 0122): what a piece's stock nature, making method, materials and specs may
// be. The store's fixed lists (../vocab) are built in, and the operator adds values of the store's
// own in Admin. Each value carries its words and what it behaves as, so the publish gate, the claim
// words and the piece's page ask a value what it does, and treat one of the store's own as they
// treat a built-in one. A saved fact holds a value's key: a built-in value's
// name, such as "cotton", or the id of an own value's row.

/** The facts whose values the store keeps in a list. */
export const VALUE_FIELDS = ["stock_nature", "making_method", "material", "spec"] as const
export type ValueField = (typeof VALUE_FIELDS)[number]

/** What the id of an own value's row starts with, as the catalog module makes it. */
export const OWN_VALUE_PREFIX = "lval"
/** An own value's key: its row's id, so new words never change what a piece's saved facts name. */
export type OwnValueId = `${typeof OWN_VALUE_PREFIX}_${string}`

/**
 * What a making method says of the hand: woven by hand on a loom, so a piece names its loom; made
 * by hand another way; or not made by hand, which supports no word about the hand.
 */
export const METHOD_KINDS = ["handwoven", "by_hand", "not_by_hand"] as const
export type MethodKind = (typeof METHOD_KINDS)[number]

/** The claim words a material can stand behind, each by the rule of ./claims that it names. */
export const MATERIAL_CLAIMS = [
  "silk",
  "tussar_silk",
  "mulberry_silk",
  "cotton",
  "wool",
  "jute",
  "brass",
  "bell_metal",
  "copper",
  "sabai_grass",
  "bamboo",
  "cane",
  "papier_mache",
] as const
export type MaterialClaim = (typeof MATERIAL_CLAIMS)[number]

/** What a value of each field means beyond its words. */
type Meanings = {
  stock_nature: { behaves_as: StockNature }
  making_method: { behaves_as: MethodKind }
  material: { claims: readonly MaterialClaim[] }
  /** The unit a new row of the spec starts with, and whether the spec states a size. */
  spec: { unit: string | null; is_size: boolean }
}

/** The keys each field's saved facts may hold. */
type Keys = {
  stock_nature: StockNature
  making_method: MakingMethod
  material: MaterialKey
  spec: SpecKey
}
export type ValueKey<Field extends ValueField> = Keys[Field] | OwnValueId

/** One value a fact may hold: its key in the saved facts, its words, and what it behaves as. */
export type ListingValue<Field extends ValueField = ValueField> = Readonly<
  { key: ValueKey<Field>; words: string; retired: boolean } & Meanings[Field]
>

/** A value of the store's own, as the operator added it: the fact it is for, and its row's id. */
export type OwnValue = {
  [Field in ValueField]: ListingValue<Field> & Readonly<{ field: Field; key: OwnValueId }>
}[ValueField]

/**
 * Every value each fact may hold, by key, the built-in ones first, then the store's own, which are
 * also listed together under `own`.
 */
export type ListingValues = Readonly<
  { own: readonly OwnValue[] } & {
    [Field in ValueField]: ReadonlyMap<string, ListingValue<Field>>
  }
>

const STOCK_NATURE_WORDS: Readonly<Record<StockNature, string>> = {
  one_of_a_kind: "One of a kind",
  small_batch: "Small batch",
  made_to_order: "Made to order",
}

// "Other" says nothing about the hand, so it supports no word about it.
const METHODS: Readonly<Record<MakingMethod, Readonly<{ words: string; behaves_as: MethodKind }>>> =
  {
    hand_block_printed: { words: "Hand block printed", behaves_as: "by_hand" },
    handwoven: { words: "Handwoven", behaves_as: "handwoven" },
    hand_embroidered: { words: "Hand embroidered", behaves_as: "by_hand" },
    hand_painted: { words: "Hand painted", behaves_as: "by_hand" },
    lost_wax_cast: { words: "Lost-wax cast", behaves_as: "by_hand" },
    hand_plaited: { words: "Hand plaited", behaves_as: "by_hand" },
    hand_carved: { words: "Hand carved", behaves_as: "by_hand" },
    wheel_thrown: { words: "Wheel thrown", behaves_as: "by_hand" },
    other: { words: "Other", behaves_as: "not_by_hand" },
  }

const SPEC_WORDS: Readonly<Record<SpecKey, string>> = {
  length: "Length",
  width: "Width",
  height: "Height",
  diameter: "Diameter",
  weight: "Weight",
  saree_length: "Saree length",
  blouse_piece: "Blouse piece",
  closure: "Closure",
  finish: "Finish",
  pattern: "Pattern",
  fibre_count: "Fibre count",
  dye: "Dyes",
}

/**
 * The claim words a built-in material stands behind: those of its own name, and "silk" for either
 * silk. A material that names only its kind, such as "metal", stands behind none.
 */
function builtInClaims(key: MaterialKey): MaterialClaim[] {
  const own = MATERIAL_CLAIMS.filter((claim) => claim === key)
  return key === "tussar_silk" || key === "mulberry_silk" ? [...own, "silk"] : own
}

const BUILT_IN: { readonly [Field in ValueField]: readonly ListingValue<Field>[] } = {
  stock_nature: STOCK_NATURES.map((key) => ({
    key,
    words: STOCK_NATURE_WORDS[key],
    behaves_as: key,
    retired: false,
  })),
  making_method: MAKING_METHODS.map((key) => ({ key, ...METHODS[key], retired: false })),
  // A material's words read inside a sentence: "Cotton and sabai grass".
  material: MATERIAL_KEYS.map((key) => ({
    key,
    words: key.replace(/_/g, " "),
    claims: builtInClaims(key),
    retired: false,
  })),
  spec: SPEC_KEYS.map((key) => ({
    key,
    words: SPEC_WORDS[key],
    unit: null,
    is_size: SIZE_SPEC_KEYS.includes(key),
    retired: false,
  })),
}

const byKey = <Value extends ListingValue>(...lists: readonly (readonly Value[])[]) =>
  new Map(lists.flat().map((value) => [value.key, value]))

/** The values each fact may hold: the built-in ones, then these of the store's own. */
export function listingValues(own: readonly OwnValue[]): ListingValues {
  const ownOf = <Field extends ValueField>(field: Field) =>
    own.filter((value): value is Extract<OwnValue, { field: Field }> => value.field === field)
  return {
    own,
    stock_nature: byKey(BUILT_IN.stock_nature, ownOf("stock_nature")),
    making_method: byKey(BUILT_IN.making_method, ownOf("making_method")),
    material: byKey(BUILT_IN.material, ownOf("material")),
    spec: byKey(BUILT_IN.spec, ownOf("spec")),
  }
}

/** The built-in values alone, for a caller whose facts name no value of the store's own. */
export const BUILT_IN_VALUES: ListingValues = listingValues([])

/** Whether a value is the store's own, by its key. A built-in key never starts as a row's id does. */
export const isOwnValue = (key: string): key is OwnValueId => key.startsWith(`${OWN_VALUE_PREFIX}_`)
