import type { ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import { HeaderSearch, SearchLink } from "./search-form"

// The old store's search-form.test.tsx over the store's own field. The old field counted the stall
// in its placeholder, and no field here gives a count (ADR 0161), so the old cases of the count are
// gone. The browser test measures the field's height, and searches with it.

vi.mock("next/navigation", () => ({ useRouter: vi.fn() }))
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

const input = (markup: string) => markup.match(/<input [^>]*>/)?.[0] ?? ""

describe("the header's search field", () => {
  it("says what a search finds in its placeholder, with no number", () => {
    const markup = renderToStaticMarkup(<HeaderSearch />)
    expect(input(markup)).toContain('placeholder="Search pieces, crafts or districts"')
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

describe("the search icon", () => {
  it("leads to the search page below 1,024 px, named for a screen reader", () => {
    expect(renderToStaticMarkup(<SearchLink />)).toMatch(
      /^<a href="\/search" aria-label="Search" class="[^"]*\blg:hidden"/
    )
  })
})
