import type { ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { readPieceCount } from "@/lib/data/pieces"

import { CountedHint, CountedSearchField } from "./search-field"
import { HeaderSearch, SearchLink } from "./search-form"

// The old store's search-form.test.tsx over the store's own fields. The old header's field counted
// the stall in its placeholder, so the input was drawn again when the count came, and a word typed
// by then was lost. The header's field has no count since ADR 0155. The not-found page's keeps it,
// as a text over the empty input (ADR 0123), and the cases of the count read that text there. The
// browser test measures the header's field's height, and searches with it.

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: Omit<ComponentProps<"a">, "href"> & { href: { pathname: string } }) => (
    <a href={href.pathname} {...rest}>
      {children}
    </a>
  ),
}))
vi.mock("@/lib/data/pieces", () => ({ readPieceCount: vi.fn() }))

const count = vi.mocked(readPieceCount)
const hint = async () => renderToStaticMarkup(await CountedHint())
/** The not-found page's field as the page's static shell holds it, before the count comes. */
const counted = () => {
  count.mockReturnValue(new Promise(() => {}))
  return renderToStaticMarkup(<CountedSearchField id="not-found-search" height="tall" />)
}
const input = (markup: string) => markup.match(/<input [^>]*>/)?.[0] ?? ""

beforeEach(() => {
  count.mockReset()
})

describe("the header's search field", () => {
  it("says what a search finds in its placeholder, with no number and no read of the stall", () => {
    const markup = renderToStaticMarkup(<HeaderSearch />)
    expect(input(markup)).toContain('placeholder="Search pieces, crafts or districts"')
    expect(count).not.toHaveBeenCalled()
  })

  it("is a search landmark that sends q to the search page, labelled for a screen reader", () => {
    const markup = renderToStaticMarkup(<HeaderSearch />)
    expect(markup).toMatch(/^<search><form action="\/search">/)
    expect(markup).not.toContain("method=")
    expect(markup).toContain('<label for="site-search" class="sr-only">Search the stall</label>')
    expect(input(markup)).toContain('id="site-search"')
    expect(input(markup)).toContain('type="search"')
    expect(input(markup)).toContain('name="q"')
    expect(input(markup)).toContain('maxLength="120"')
    // A phone leaves a craft's name as it is typed.
    expect(input(markup)).toMatch(/autoCorrect="off" autoCapitalize="none" spellCheck="false"/)
  })
})

describe("the not-found page's search field", () => {
  it("counts the pieces the stall has for sale in its hint", async () => {
    count.mockResolvedValue(73)
    expect(await hint()).toBe("Search 73 pieces, crafts or districts")
    count.mockResolvedValue(1)
    expect(await hint()).toBe("Search 1 piece, crafts or districts")
  })

  it("leaves the count out when the stall can't be read, as the static shell does", async () => {
    count.mockResolvedValue(null)
    expect(await hint()).toBe("Search pieces, crafts or districts")
    expect(counted()).toContain("Search pieces, crafts or districts")
  })

  it("holds the hint in a text of its own, hidden from a screen reader and gone once the field has a word", () => {
    const markup = counted()
    // One input, outside the part that streams in: the count never draws it again.
    expect(markup.match(/<input /g)).toHaveLength(1)
    expect(markup.indexOf("<input ")).toBeLessThan(markup.indexOf("Search pieces,"))
    expect(input(markup)).toMatch(/placeholder=" "/)
    expect(markup).toMatch(/<span aria-hidden="true" class="[^"]*peer-placeholder-shown:flex"/)
  })
})

describe("the search icon", () => {
  it("leads to the search page below 1,024 px, named for a screen reader", () => {
    expect(renderToStaticMarkup(<SearchLink />)).toMatch(
      /^<a href="\/search" aria-label="Search" class="[^"]*\blg:hidden"/
    )
  })
})
