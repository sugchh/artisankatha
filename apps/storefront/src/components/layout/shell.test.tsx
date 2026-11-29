import type { ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import { SiteFooter } from "./site-footer"
import { SiteHeader } from "./site-header"

// A test has no Next.js router, so a plain link stands in for next/link.
vi.mock("next/link", () => ({
  default: ({ children, ...rest }: ComponentProps<"a">) => <a {...rest}>{children}</a>,
}))
// The header's account and bag read at request time. This test draws the header before they answer.
vi.mock("@/lib/data/account", () => ({ readHeaderAccount: vi.fn() }))
vi.mock("@/lib/data/bag", () => ({ readBagOrNone: vi.fn() }))

describe("the shell", () => {
  it("has a header with the link home, named for the store, then the account's place and the bag", () => {
    const html = renderToStaticMarkup(<SiteHeader />)

    // Before the session is read: the account's empty place, then the bag without a count.
    expect(html).toMatch(/^<header\b/)
    expect(html.match(/<a\b[^>]*>/g)).toEqual([
      expect.stringMatching(/href="\/".*aria-label="artisankatha, home"/),
      expect.stringMatching(/aria-label="Bag"/),
    ])
    expect(html).toMatch(/<span aria-hidden="true" class="[^"]*size-11[^"]*"><\/span><a\b/)
  })

  it("has a footer that names Nanritam, SPECTRA's GSTIN and the currency", () => {
    const html = renderToStaticMarkup(<SiteFooter />)

    expect(html).toMatch(/^<footer\b/)
    expect(html).toContain("Nanritam. GSTIN 19ACZFS8610F1ZG (SPECTRA). Prices in rupees.")
  })
})
