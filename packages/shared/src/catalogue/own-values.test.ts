import { describe, expect, it } from "vitest"

import { NewValueV1, OwnValueV1, wordsProblem, type NewValue } from "./own-values"
import type { OwnValue } from "./values"

// What the operator may add to the listing values, and why the store refuses some words (ADR 0122).

describe("a value to add", () => {
  it("has its words tidied: trimmed, with one space between two", () => {
    expect(
      NewValueV1.parse({
        field: "stock_nature",
        words: "  Seasonal   batch ",
        behaves_as: "small_batch",
      })
    ).toEqual({ field: "stock_nature", words: "Seasonal batch", behaves_as: "small_batch" })
  })

  it("must say what it behaves as, in the words of its own field", () => {
    const refused = [
      { field: "stock_nature", words: "Seasonal batch" },
      { field: "stock_nature", words: "Seasonal batch", behaves_as: "by_hand" },
      { field: "making_method", words: "Block printed", behaves_as: "small_batch" },
      { field: "material", words: "shola pith" },
      { field: "material", words: "shola pith", claims: ["handmade"] },
      { field: "spec", words: "Depth", unit: "cm" },
      { field: "craft", words: "Shola" },
    ]
    for (const value of refused) expect(NewValueV1.safeParse(value).success).toBe(false)
  })

  it("has 1 to 40 characters of words", () => {
    const named = (words: string) =>
      NewValueV1.safeParse({ field: "material", words, claims: [] }).success
    expect(named("x".repeat(40))).toBe(true)
    expect(named("x".repeat(41))).toBe(false)
    expect(named("   ")).toBe(false)
  })

  it("has a unit when it is a size", () => {
    const size = { field: "spec", words: "Depth", is_size: true }
    expect(NewValueV1.safeParse({ ...size, unit: "cm" }).success).toBe(true)
    expect(NewValueV1.safeParse({ ...size, unit: null }).error?.issues).toMatchObject([
      { path: ["unit"], message: "A size needs its unit." },
    ])
    expect(NewValueV1.safeParse({ ...size, unit: null, is_size: false }).success).toBe(true)
  })

  it("has no character a reader can't see, and at least one letter or digit", () => {
    const wordsOf = (words: string) =>
      NewValueV1.safeParse({ field: "material", words, claims: [] }).data?.words
    expect(wordsOf("shola\u00AD pi\u200Bth")).toBe("shola pith")
    expect(wordsOf("\u200B")).toBeUndefined()
    expect(wordsOf("...")).toBeUndefined()
    // Hindi writes some letter pairs with a joiner, which stays.
    expect(wordsOf("क्\u200Dष")).toBe("क्\u200Dष")
  })

  it("comes back from its row without the columns of another field", () => {
    const row = {
      key: "lval_shola",
      field: "material",
      words: "shola pith",
      claims: [],
      behaves_as: null,
      unit: null,
      is_size: null,
      retired: false,
    }
    expect(OwnValueV1.parse(row)).toEqual({
      key: "lval_shola",
      field: "material",
      words: "shola pith",
      claims: [],
      retired: false,
    })
    expect(OwnValueV1.safeParse({ ...row, key: "cotton" }).success).toBe(false)
  })
})

describe("wordsProblem", () => {
  const material = (words: string, claims: ("silk" | "cotton")[] = []): NewValue => ({
    field: "material",
    words,
    claims,
  })
  const method = (
    words: string,
    behaves_as: "handwoven" | "by_hand" | "not_by_hand"
  ): NewValue => ({ field: "making_method", words, behaves_as })
  const nature = (words: string): NewValue => ({
    field: "stock_nature",
    words,
    behaves_as: "small_batch",
  })
  const spec = (words: string, unit: string | null): NewValue => ({
    field: "spec",
    words,
    unit,
    is_size: false,
  })
  const shola = (retired: boolean): OwnValue => ({
    field: "material",
    key: "lval_shola",
    words: "shola pith",
    claims: [],
    retired,
  })

  it("has none for new words that claim nothing", () => {
    const fresh = [material("shola pith"), nature("Seasonal batch"), spec("Depth", "cm")]
    for (const value of fresh) expect(wordsProblem(value, [])).toBeNull()
  })

  it("refuses words the same fact has already, whatever their case, hyphens or full stops", () => {
    expect(wordsProblem(material("Jute"), [])).toBe('"jute" is in the list already.')
    expect(wordsProblem(method("lost wax cast", "by_hand"), [])).toBe(
      '"Lost-wax cast" is in the list already.'
    )
    expect(wordsProblem(nature("Made to order."), [])).toBe(
      '"Made to order" is in the list already.'
    )
    expect(wordsProblem(material("Shola pith"), [shola(false)])).toBe(
      '"shola pith" is in the list already.'
    )
    expect(wordsProblem(material("Shola pith"), [shola(true)])).toBe(
      '"shola pith" is in the list already, retired. Bring it back instead.'
    )
    // Another fact may use the same words.
    expect(wordsProblem(nature("Shola pith"), [shola(false)])).toBeNull()
  })

  it("refuses a claim word the value doesn't stand behind, since every piece would show it", () => {
    expect(wordsProblem(nature("Limited edition"), [])).toBe(
      'These words say "Limited edition", which is never allowed in product copy. Use other words.'
    )
    expect(wordsProblem(material("eri silk"), [])).toBe(
      'These words say "silk", which needs a silk material. Use other words, or add it with that claim word ticked.'
    )
    expect(wordsProblem(method("Handmade lace", "not_by_hand"), [])).toBe(
      'These words say "Handmade", which needs a hand making method. Use other words, or add it with another choice under Behaves as.'
    )
    expect(wordsProblem(spec("Fibre content", "% pure silk"), [])).toBe(
      'These words say "pure silk", which needs a silk material. Use other words.'
    )
  })

  it("takes a claim word the value itself stands behind", () => {
    expect(wordsProblem(material("eri silk", ["silk"]), [])).toBeNull()
    expect(wordsProblem(method("Handmade lace", "by_hand"), [])).toBeNull()
    expect(wordsProblem(method("Handloom jamdani", "handwoven"), [])).toBeNull()
  })
})
