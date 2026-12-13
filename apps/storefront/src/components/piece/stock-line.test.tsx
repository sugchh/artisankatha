import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import type { StockLine } from "@/lib/piece"

import { StockLineView } from "./stock-line"

// The stock line under a piece's price, as the server draws it. The old store's cases for it are in
// product-page.test.tsx, which comes with slice 32 (ADR 0110), so the store's own stand in, with
// the old cases' markup checks (ADR 0077).
const draw = (line: StockLine) => renderToStaticMarkup(<StockLineView line={line} />)

describe("StockLineView", () => {
  it("draws the rani last-few dot, then the count in digits in 700", () => {
    expect(draw({ mark: "last-few", lead: "3 left in this batch" })).toMatch(
      /<p id="stock-line"[^>]*><span aria-hidden="true" class="[^"]*\bbg-rani\b[^"]*"><\/span><span class="font-bold">3 left in this batch<\/span><\/p>/
    )
  })

  it("draws a neem dot beside In stock", () => {
    expect(draw({ mark: "dot", lead: "In stock" })).toMatch(
      /<span aria-hidden="true" class="[^"]*\bbg-neem\b[^"]*"><\/span><span class="font-bold">In stock<\/span>/
    )
  })

  it("draws a kajal ring beside Sold out, in kajal words", () => {
    expect(draw({ mark: "ring", lead: "Sold out" })).toMatch(
      /<p id="stock-line" class="[^"]*\btext-kajal\b[^"]*"><span aria-hidden="true" class="[^"]*\bborder-kajal\b[^"]*"><\/span><span class="font-bold">Sold out<\/span><\/p>/
    )
  })
})
