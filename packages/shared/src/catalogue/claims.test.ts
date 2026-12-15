import { describe, expect, it } from "vitest"

import { MUST_FAIL, MUST_PASS, type ClaimFacts } from "./claims.fixtures"
import { lintClaims } from "./claims"
import { ProductDetailsV1, resolveFacts } from "./details"
import { BUILT_IN_VALUES } from "./values"

// The old store's claims.test.ts. The seam is the claim words' rule: a text and a piece's facts in,
// the claim words no fact supports out, each as the text wrote it. The phrase fixtures are the
// specification, and the cases below them pin the sentence each finding carries into the panel. A
// saved fact is the owner's word (ADR 0112), so a reason no longer asks for a confirmed fact or a
// confirmed source: it names the fact.

const factsOf = (facts: ClaimFacts | undefined) =>
  facts === undefined ? null : resolveFacts(ProductDetailsV1.parse(facts), BUILT_IN_VALUES)

describe("lintClaims on the must-pass phrases", () => {
  it.each(MUST_PASS.map((phrase) => [phrase.text, phrase] as const))(
    "passes %j",
    (_text, phrase) => {
      expect(lintClaims(phrase.text, factsOf(phrase.facts))).toEqual([])
    }
  )
})

describe("lintClaims findings", () => {
  it("say, for each word as written, what would allow it or that nothing does", () => {
    expect(lintClaims("Handmade, eco-friendly, pure silk and GI.", null)).toEqual([
      { word: "Handmade", reason: "needs a hand making method" },
      { word: "eco-friendly", reason: "is never allowed in product copy" },
      { word: "pure silk", reason: "needs a silk material" },
      {
        word: "GI",
        reason: "needs a certification with its number, which no piece can record yet",
      },
    ])
    expect(lintClaims("Hand-painted.", null)).toEqual([
      { word: "Hand-painted", reason: "needs the making method hand painted" },
    ])
  })

  it("see through a character that takes no room", () => {
    expect(lintClaims("Hand\u00ADmade, pure si\u200Blk.", null)).toEqual([
      { word: "Handmade", reason: "needs a hand making method" },
      { word: "pure silk", reason: "needs a silk material" },
    ])
  })

  it("find nothing in an empty text", () => {
    expect(lintClaims("", null)).toEqual([])
  })
})

describe("lintClaims on the must-fail phrases", () => {
  it.each(MUST_FAIL.map((phrase) => [phrase.text, phrase.words, phrase] as const))(
    "flags %j, naming %j",
    (_text, words, phrase) => {
      const findings = lintClaims(phrase.text, factsOf(phrase.facts))
      expect(findings.map((finding) => finding.word)).toEqual(words)
    }
  )
})
