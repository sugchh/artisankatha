import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import type { StockLine } from "@/lib/piece"

import { StockLineView } from "./stock-line"

// The stock line under a piece's price, as the server draws it. The old store's cases for it are in
// product-page.test.tsx, which reads the whole page (app/products/[handle]/page.test.tsx since
// lesson 106); these draw the line alone, with the old cases' markup checks (ADR 0077).
const draw = (line: StockLine) => renderToStaticMarkup(<StockLineView line={line} />)

describe("StockLineView", () => {
  it("draws the rani last-few dot, then the count in digits in 700", () => {
    expect(draw({ mark: "last-few", lead: "3 left in this batch", rest: null })).toMatch(
      /<p id="stock-line"[^>]*><span aria-hidden="true" class="[^"]*\bbg-rani\b[^"]*"><\/span><span class="font-bold">3 left in this batch<\/span><\/p>/
    )
  })

  it("draws a neem dot beside In stock", () => {
    expect(draw({ mark: "dot", lead: "In stock", rest: null })).toMatch(
      /<span aria-hidden="true" class="[^"]*\bbg-neem\b[^"]*"><\/span><span class="font-bold">In stock<\/span>/
    )
  })

  it("draws a kajal ring beside Sold out, in kajal words", () => {
    expect(draw({ mark: "ring", lead: "Sold out", rest: null })).toMatch(
      /<p id="stock-line" class="[^"]*\btext-kajal\b[^"]*"><span aria-hidden="true" class="[^"]*\bborder-kajal\b[^"]*"><\/span><span class="font-bold">Sold out<\/span><\/p>/
    )
  })

  it("draws a one-of-a-kind piece's words after its lead, and the house of one that has found a home in the words' kajal", () => {
    expect(
      draw({
        mark: "dot",
        lead: "One of a kind.",
        rest: "The piece in the photos is the one you get.",
      })
    ).toContain(
      '<span class="font-bold">One of a kind.</span><span class="text-small text-dust">The piece in the photos is the one you get.</span>'
    )
    expect(draw({ mark: "home", lead: "This piece has found a home", rest: null })).toMatch(
      /<p id="stock-line" class="[^"]*\btext-kajal\b[^"]*"><svg (?![^>]*text-neem)[^>]*>.*<\/svg><span class="font-bold">This piece has found a home<\/span>/
    )
  })

  // The store's own case: a piece other shoppers are paying for (ADR 0137).
  it("draws the clock of a reserved piece in the words' kajal, then why, in small dust", () => {
    expect(
      draw({
        mark: "clock",
        lead: "Temporarily reserved",
        rest: "Someone is paying for the last one right now.",
      })
    ).toMatch(
      /<p id="stock-line" class="[^"]*\btext-kajal\b[^"]*"><svg (?![^>]*text-)[^>]*class="[^"]*\blucide-clock size-4 shrink-0"[^>]*>.*<\/svg><span class="font-bold">Temporarily reserved<\/span><span class="text-small text-dust">Someone is paying for the last one right now\.<\/span><\/p>/
    )
  })
})
