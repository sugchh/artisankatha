import { CRAFTS, type Craft } from "@artisankatha/shared"
import { describe, expect, it } from "vitest"

import { catalogue } from "@/lib/catalogue.fixtures"

import { cancelSearchHref, searchEndPanel, searchNoMatchLine, searchResultsLine } from "./search"

// The old store's lib/search.test.ts, whole, but for two things. A craft's order is the stall's
// own, most sold first, so the line's crafts come in the answer's order (ADR 0121). And the
// examples of a search with no match are the stall's first two crafts, for the same reason.

const craft = (handle: string): Craft => {
  const found = CRAFTS.find((candidate) => candidate.handle === handle)
  if (!found) throw new Error(`no craft ${handle}`)
  return found
}

describe("searchResultsLine", () => {
  const value = (key: string, count: number) => ({ key, label: key, count, images: [] })
  const found = (crafts: ReturnType<typeof value>[], total: number) =>
    catalogue({ total, facets: { craft: crafts, type: [], price: [] } })

  it("names the crafts the pieces found come from, in the answer's order, and leaves out a craft with none", () => {
    const answer = found([value("kantha", 4), value("dokra", 2), value("sabai", 0)], 6)
    expect(searchResultsLine(answer, false)).toBe("From Kantha and Dokra.")
  })

  it("says when every piece found is of one craft", () => {
    expect(searchResultsLine(found([value("sabai", 7)], 7), false)).toBe("All from Sabai.")
    expect(searchResultsLine(found([value("sabai", 1)], 1), false)).toBe("From Sabai.")
  })

  it("says nothing under filters, whose facet counts are not the pieces shown, or with no craft known", () => {
    expect(searchResultsLine(found([value("kantha", 4)], 4), true)).toBeNull()
    expect(searchResultsLine(found([value("ajrakh", 3)], 3), false)).toBeNull()
  })
})

describe("searchEndPanel", () => {
  it("closes every piece found with the way to every craft", () => {
    expect(searchEndPanel({ term: "basket", outside: 0, total: 7 })).toEqual({
      title: 'That\'s every piece for "basket"',
      line: null,
      action: { to: "crafts", label: "See all crafts" },
    })
  })

  it("says how many found pieces the filters leave out, and offers them all", () => {
    expect(searchEndPanel({ term: "kantha", outside: 26, total: 30 })).toEqual({
      title: "That's every piece that matches",
      line: '26 more pieces for "kantha" wait outside your filters.',
      action: { to: "clear", label: 'See all 30 pieces for "kantha"' },
    })
    expect(searchEndPanel({ term: "kantha", outside: 1, total: 5 }).line).toBe(
      '1 more piece for "kantha" waits outside your filters.'
    )
  })
})

describe("cancelSearchHref", () => {
  const host = "storefront.localhost:8080"
  const home = { pathname: "/" }

  it("goes back to the page of the stall the shopper came from, its query kept", () => {
    expect(cancelSearchHref(`http://${host}/shop?sort=price_asc`, host)).toEqual({
      pathname: "/shop",
      search: "?sort=price_asc",
    })
    expect(cancelSearchHref(`http://${host}/crafts/kantha`, host)).toEqual({
      pathname: "/crafts/kantha",
      search: "",
    })
    expect(cancelSearchHref(`http://${host}/search?q=kantha`, host)).toEqual({
      pathname: "/search",
      search: "?q=kantha",
    })
  })

  it("goes home when the page it came from is unknown, another site's, or the search start itself", () => {
    expect(cancelSearchHref(null, host)).toEqual(home)
    expect(cancelSearchHref(`http://${host}/shop`, null)).toEqual(home)
    expect(cancelSearchHref("not a url", host)).toEqual(home)
    expect(cancelSearchHref("https://www.instagram.com/", host)).toEqual(home)
    expect(cancelSearchHref(`http://${host}/search`, host)).toEqual(home)
    expect(cancelSearchHref(`http://${host}/search?q=%20&sort=price_asc`, host)).toEqual(home)
  })

  it("never writes a path another host would read", () => {
    expect(cancelSearchHref(`http://${host}//evil.example/x`, host)).toEqual(home)
    expect(cancelSearchHref(`http://${host}/\\evil.example/x`, host)).toEqual(home)
  })
})

describe("searchNoMatchLine", () => {
  it("says what search covers, with the stall's first two crafts as the examples", () => {
    expect(searchNoMatchLine([craft("kantha"), craft("dokra"), craft("sabai")])).toBe(
      "Search looks at piece names, crafts, item types and districts. Try one word, like Kantha or Dokra."
    )
  })

  it("gives one example with one craft, and none with none, never a craft the stall does not sell", () => {
    expect(searchNoMatchLine([craft("dokra")])).toBe(
      "Search looks at piece names, crafts, item types and districts. Try one word, like Dokra."
    )
    expect(searchNoMatchLine([])).toBe(
      "Search looks at piece names, crafts, item types and districts."
    )
  })

  // The store's own: most sold first can put Chhau mask making second, which is no one word.
  it("gives no example of more than one word", () => {
    expect(
      searchNoMatchLine([craft("kantha"), craft("chhau-mask-making"), craft("pattachitra")])
    ).toMatch(/ Try one word, like Kantha or Pattachitra\.$/)
  })
})
