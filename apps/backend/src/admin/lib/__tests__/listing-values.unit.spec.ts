import type { OwnValue } from "@artisankatha/shared"

import {
  BLANK,
  behaviourOf,
  builtInWords,
  onPieces,
  renameProblem,
  valueOf,
} from "../listing-values"

// What the Listing values page says and posts (ADR 0122). The rules are the shared package's, and
// its own tests hold them: these cases hold the page's words, and that a draft becomes a body the
// route takes.

const own = {
  seasonal: {
    field: "stock_nature",
    key: "lval_seasonal",
    words: "Seasonal batch",
    behaves_as: "small_batch",
    retired: false,
  },
  jamdani: {
    field: "making_method",
    key: "lval_jamdani",
    words: "Jamdani woven",
    behaves_as: "handwoven",
    retired: false,
  },
  shola: { field: "material", key: "lval_shola", words: "shola pith", claims: [], retired: false },
  eri: {
    field: "material",
    key: "lval_eri",
    words: "eri silk",
    claims: ["silk", "mulberry_silk"],
    retired: false,
  },
  depth: {
    field: "spec",
    key: "lval_depth",
    words: "Depth",
    unit: "cm",
    is_size: true,
    retired: false,
  },
  motif: {
    field: "spec",
    key: "lval_motif",
    words: "Motif",
    unit: null,
    is_size: false,
    retired: false,
  },
} satisfies Record<string, OwnValue>

describe("a value's row", () => {
  it("says what the value behaves as, in the operator's words", () => {
    expect(Object.values(own).map(behaviourOf)).toEqual([
      "Behaves as small batch",
      "Woven by hand on a loom",
      "Supports no claim word",
      "Supports the words silk, mulberry silk",
      "A size, in cm",
      "Not a size",
    ])
    expect(behaviourOf({ ...own.eri, claims: ["silk"] })).toBe("Supports the word silk")
  })

  it("counts the pieces that have it", () => {
    expect([0, 1, 2].map(onPieces)).toEqual(["On no piece", "On 1 piece", "On 2 pieces"])
  })

  it("stands above the fact's built-in values", () => {
    expect(builtInWords("stock_nature")).toBe("One of a kind, Small batch, Made to order")
    expect(builtInWords("material")).toContain("Sabai grass")
  })
})

describe("a draft", () => {
  it("becomes the body its fact's route takes, with no part of another fact", () => {
    const drafts = [
      [
        "stock_nature",
        { ...BLANK, words: " Monsoon  batch", behaves_as: "small_batch" },
        { field: "stock_nature", words: "Monsoon batch", behaves_as: "small_batch" },
      ],
      [
        "making_method",
        { ...BLANK, words: "Block printed", behaves_as: "by_hand", unit: "cm" },
        { field: "making_method", words: "Block printed", behaves_as: "by_hand" },
      ],
      [
        "material",
        { ...BLANK, words: "eri silk", claims: ["silk"] },
        { field: "material", words: "eri silk", claims: ["silk"] },
      ],
      [
        "spec",
        { ...BLANK, words: "Motif", unit: " " },
        { field: "spec", words: "Motif", unit: null, is_size: false },
      ],
    ] as const
    for (const [field, draft, value] of drafts) {
      expect(valueOf(field, draft, [])).toEqual({ value })
    }
  })

  it("says under each field what to fix", () => {
    expect(valueOf("stock_nature", BLANK, [])).toEqual({
      problems: { words: "Type its words.", behaves_as: "Choose one." },
    })
    expect(valueOf("spec", { ...BLANK, words: "Depth", is_size: true }, [])).toEqual({
      problems: { unit: "A size needs its unit. Type it, such as cm." },
    })
    expect(valueOf("material", { ...BLANK, words: "Shola pith" }, [own.shola])).toEqual({
      problems: { words: '"shola pith" is in the list already.' },
    })
  })
})

describe("new words for a value", () => {
  const all = Object.values(own)

  it("may be the value's own in another case, and not another value's", () => {
    expect(renameProblem(own.shola, "Shola Pith", all)).toBeUndefined()
    expect(renameProblem(own.shola, " Eri  silk ", all)).toBe('"eri silk" is in the list already.')
    expect(renameProblem(own.seasonal, "  ", all)).toBe("Type its words.")
    expect(renameProblem(own.seasonal, "Rare batch", all)).toBe(
      'These words say "Rare", which is never allowed in product copy. Use other words.'
    )
  })
})
