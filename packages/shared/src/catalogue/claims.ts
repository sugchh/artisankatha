import type { MakingMethod, MaterialKey } from "../vocab/index"
import type { ProductDetails } from "./details"

// The claim words: finds the words in one text (a title, a subtitle, a description or a
// photograph's alt text) that no fact of the piece supports, and names each as the text wrote it.
// The publish gate runs it on every text of a piece, so a claim without its fact hides the piece
// at the next read. A saved fact is the owner's word (ADR 0112), so a fact that is filled in
// supports its claim: nothing asks where it came from.
//
// Matching is on whole words, case-insensitive, after Unicode normalisation, against a fixed list
// of forms for each rule, never a bare prefix: "gift", "Giridih" and "rarely" pass. A form's words
// may be joined in the text by spaces or hyphens ("hand made" matches "Hand-made"), but no other
// mark joins them, so words either side of a full stop or a comma are never one claim. The longest
// form at a position wins.

/** One claim word no fact supports. */
export type ClaimFinding = Readonly<{
  /** The words as the text wrote them, such as "Hand-made". */
  word: string
  /** Why it is not allowed, as the end of the operator's sentence: "needs ...", "is never ...". */
  reason: string
}>

type ClaimRule = Readonly<{
  forms: readonly string[]
  reason: string
  /** Whether the piece's facts support the claim. Never, without facts. */
  allows: (facts: ProductDetails) => boolean
  /** A material word: followed by a word of `LOOKS` it describes appearance, not composition. */
  material?: true
}>

// Whether each making method is done by hand, which alone supports "handmade": `other` says
// nothing about the hand. A method added to the list must be classed here before this file
// compiles, so none counts as done by hand by default.
const BY_HAND: Readonly<Record<MakingMethod, boolean>> = {
  hand_block_printed: true,
  handwoven: true,
  hand_embroidered: true,
  hand_painted: true,
  lost_wax_cast: true,
  hand_plaited: true,
  hand_carved: true,
  wheel_thrown: true,
  other: false,
}
const HAND_METHODS = (Object.keys(BY_HAND) as MakingMethod[]).filter((method) => BY_HAND[method])

/** One of the making methods. */
const madeBy = (facts: ProductDetails, methods: readonly MakingMethod[]) =>
  facts.making_method !== null && methods.includes(facts.making_method)

/** One of the materials. */
const madeOf = (facts: ProductDetails, keys: readonly MaterialKey[]) =>
  keys.some((key) => facts.materials.includes(key))

const NEVER_ALLOWED = "is never allowed in product copy"
/** The `allows` of a word no fact can support. */
const noFact = () => false

/** The claim a specific material makes; its key names it in the operator's sentence. */
const materialRule = (key: MaterialKey, forms: readonly string[]): ClaimRule => ({
  forms,
  reason: `needs the material ${key.replace(/_/g, " ")}`,
  allows: (facts) => madeOf(facts, [key]),
  material: true,
})

// "bamboo-like stems", a "copper-coloured border", a "bamboo motif" or a "brass finish" say how a
// piece looks, so a material word followed by one of these is no claim about what it is made of.
const LOOKS = new Set([
  "like",
  "toned",
  "tone",
  "coloured",
  "colored",
  "colour",
  "color",
  "pattern",
  "patterned",
  "motif",
  "motifs",
  "effect",
  "look",
  "finish",
  "finished",
])

/** The claim a hand process makes, which only that making method supports. */
const methodRule = (method: MakingMethod, forms: readonly string[]): ClaimRule => ({
  forms,
  reason: `needs the making method ${method.replace(/_/g, " ")}`,
  allows: (facts) => madeBy(facts, [method]),
})

// The old store's rows, in its order.
const RULES: readonly ClaimRule[] = [
  {
    forms: ["handmade", "hand made", "handcrafted", "hand crafted", "made by hand"],
    reason: "needs a hand making method",
    allows: (facts) => madeBy(facts, HAND_METHODS),
  },
  {
    forms: ["handloom", "hand loom", "handloomed", "hand loomed", "handwoven", "hand woven"],
    reason: "needs the making method handwoven, with its loom type",
    allows: (facts) => madeBy(facts, ["handwoven"]) && facts.loom_type !== null,
  },
  methodRule("hand_painted", ["hand painted", "handpainted", "painted by hand"]),
  methodRule("hand_block_printed", [
    "hand block printed",
    "handblock printed",
    "hand block print",
    "block printed by hand",
  ]),
  methodRule("hand_embroidered", [
    "hand embroidered",
    "hand embroidery",
    "embroidered by hand",
    "hand stitched",
  ]),
  methodRule("lost_wax_cast", ["lost wax", "cire perdue"]),
  // The other hand methods of the vocabulary claim their own process alike.
  methodRule("hand_carved", ["hand carved", "handcarved", "carved by hand"]),
  methodRule("hand_plaited", ["hand plaited", "plaited by hand"]),
  methodRule("wheel_thrown", ["wheel thrown", "hand thrown"]),
  // GI (GI Act s.22) and every other certification need a certification with its number, a fact
  // no piece can record yet, so nothing supports these words.
  {
    forms: [
      "gi",
      "gi tag",
      "gi tagged",
      "geographical indication",
      "silk mark",
      "silkmark",
      "india handloom brand",
      "handloom mark",
      "craftmark",
      "craft mark",
      "certified",
      "certificate",
      "certification",
    ],
    reason: "needs a certification with its number, which no piece can record yet",
    allows: noFact,
  },
  {
    forms: [
      "natural dye",
      "natural dyes",
      "natural dyed",
      "naturally dyed",
      "vegetable dye",
      "vegetable dyes",
      "vegetable dyed",
      "azo free",
    ],
    reason: "needs a dye spec",
    allows: (facts) => facts.specs.some((spec) => spec.key === "dye"),
  },
  // Silk alone is either silk of the vocabulary.
  {
    forms: ["silk", "pure silk", "100% silk"],
    reason: "needs a silk material",
    allows: (facts) => madeOf(facts, ["tussar_silk", "mulberry_silk"]),
    material: true,
  },
  materialRule("tussar_silk", ["tussar", "tussar silk", "tasar", "tasar silk"]),
  materialRule("mulberry_silk", ["mulberry silk"]),
  materialRule("cotton", ["cotton", "pure cotton", "100% cotton"]),
  materialRule("wool", ["wool", "woollen", "woolen", "pure wool", "100% wool"]),
  materialRule("jute", ["jute"]),
  materialRule("brass", ["brass", "pure brass", "solid brass"]),
  materialRule("bell_metal", ["bell metal"]),
  materialRule("copper", ["copper", "pure copper"]),
  // Not "sabai" alone: Sabai is also the craft's name.
  materialRule("sabai_grass", ["sabai grass"]),
  materialRule("bamboo", ["bamboo"]),
  materialRule("cane", ["cane"]),
  materialRule("papier_mache", ["papier mache"]),
  {
    forms: ["sterling silver", "pure silver", "925 silver"],
    reason: "names a material the vocabularies do not have yet",
    allows: noFact,
    material: true,
  },
  {
    forms: ["antique", "vintage", "heirloom", "heirloom grade"],
    reason: NEVER_ALLOWED,
    allows: noFact,
  },
  {
    forms: [
      "sustainable",
      "sustainably",
      "eco",
      "eco friendly",
      "ecofriendly",
      "environment friendly",
      "environmentally friendly",
      "organic",
      "ethical",
      "ethically",
      "zero waste",
      "carbon neutral",
    ],
    reason: NEVER_ALLOWED,
    allows: noFact,
  },
  { forms: ["food safe", "foodsafe", "food grade"], reason: NEVER_ALLOWED, allows: noFact },
  // The store's voice: never in a piece's words.
  {
    forms: ["authentic", "exclusive", "exclusively", "rare", "limited edition"],
    reason: NEVER_ALLOWED,
    allows: noFact,
  },
  {
    forms: ["unesco", "award winning", "award winner", "national awardee", "national award"],
    reason: NEVER_ALLOWED,
    allows: noFact,
  },
]

type Form = Readonly<{ words: readonly string[]; rule: ClaimRule }>
type Token = Readonly<{ text: string; start: number; end: number; phrase: number }>

/** Lower case, accents and abbreviation dots off: "Mâché" reads "mache", "G.I." reads "gi". */
const normalise = (word: string) =>
  word
    .normalize("NFKD")
    .replace(/[\p{M}.]/gu, "")
    .toLowerCase()

// Every form, indexed by its first word and longest first, so each word of
// a text costs one lookup.
const FORMS = new Map<string, Form[]>()
for (const rule of RULES) {
  for (const form of rule.forms) {
    const words = form.split(" ")
    const first = words[0] as string
    FORMS.set(first, [...(FORMS.get(first) ?? []), { words, rule }])
  }
}
for (const forms of FORMS.values()) forms.sort((a, b) => b.words.length - a.words.length)

/** A word, or a dotted abbreviation such as "G.I.", which reads as one word. */
const WORD = /(?:\p{L}\.){2,}|[\p{L}\p{M}\p{N}%]+/gu
/** What may sit between two words of one claim: spaces and hyphens only. */
const JOIN = /^[\s\-‐‑]*$/u

function tokenise(text: string): Token[] {
  const tokens: Token[] = []
  let phrase = 0
  let previousEnd = 0
  for (const match of text.matchAll(WORD)) {
    const start = match.index
    if (tokens.length > 0 && !JOIN.test(text.slice(previousEnd, start))) phrase += 1
    previousEnd = start + match[0].length
    tokens.push({ text: normalise(match[0]), start, end: previousEnd, phrase })
  }
  return tokens
}

function formAt(tokens: readonly Token[], index: number): Form | undefined {
  const first = tokens[index] as Token
  return FORMS.get(first.text)?.find((form) =>
    form.words.every((word, offset) => {
      const token = tokens[index + offset]
      return token !== undefined && token.phrase === first.phrase && token.text === word
    })
  )
}

/** The claim words in `text` that `facts` do not support; none, when every claim is supported. */
export function lintClaims(text: string, facts: ProductDetails | null): ClaimFinding[] {
  const tokens = tokenise(text)
  const findings: ClaimFinding[] = []
  const named = new Set<string>()
  let index = 0
  while (index < tokens.length) {
    const form = formAt(tokens, index)
    if (!form) {
      index += 1
      continue
    }
    const last = tokens[index + form.words.length - 1] as Token
    const next = tokens[index + form.words.length]
    const look = form.rule.material && next?.phrase === last.phrase && LOOKS.has(next.text)
    const key = form.words.join(" ")
    if (!look && !(facts && form.rule.allows(facts)) && !named.has(key)) {
      named.add(key)
      findings.push({
        word: text.slice((tokens[index] as Token).start, last.end),
        reason: form.rule.reason,
      })
    }
    index += form.words.length
  }
  return findings
}
