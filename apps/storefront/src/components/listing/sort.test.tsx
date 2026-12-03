import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { Sort } from "./sort"

// Sort as the server writes it. Three of these lines are the old listing test's own lines for
// Sort (its lines 188 to 192); the rest of that file comes with round 3's catalogue answer
// (ADR 0052).

describe("Sort", () => {
  it("is a disclosure whose summary names the sort order shown", () => {
    const markup = renderToStaticMarkup(<Sort sort="price_desc" path="/shop" />)

    expect(markup).toMatch(/^<details/)
    expect(markup).toMatch(/<summary[^>]*>.*Sort.*Price, high to low.*<\/summary>/)
  })

  it("lists the three sort orders as radios named sort, the one shown checked", () => {
    const markup = renderToStaticMarkup(<Sort sort="price_desc" path="/shop" />)

    expect(markup.match(/<input type="radio"[^>]* name="sort"/g)).toHaveLength(3)
    expect(markup).toMatch(/<input type="radio"[^>]* name="sort" checked="" value="price_desc"/)
    expect(markup.match(/ checked=""/g)).toHaveLength(1)
    for (const label of ["Newest", "Price, low to high", "Price, high to low"]) {
      expect(markup).toContain(`${label}</label>`)
    }
  })

  it("groups the radios under a legend, and gives each label its own radio's id", () => {
    const markup = renderToStaticMarkup(<Sort sort="newest" path="/shop" />)
    const targets = [...markup.matchAll(/<label for="([^"]+)"/g)].map((match) => match[1])
    const ids = [...markup.matchAll(/<input type="radio"[^>]* id="([^"]+)"/g)].map(
      (match) => match[1]
    )

    expect(markup).toMatch(/<fieldset[^>]*><legend[^>]*>Sort by<\/legend>/)
    expect(new Set(ids).size).toBe(3)
    expect(targets).toEqual(ids)
  })

  it("ends in a submit button, so a shopper can sort without the page's scripts", () => {
    const markup = renderToStaticMarkup(<Sort sort="newest" path="/shop" />)

    expect(markup).toMatch(/<button type="submit"[^>]*>Sort<\/button>/)
    expect(markup).not.toContain("<script")
  })
})
