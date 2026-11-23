import type { ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import { SiteFooter } from "./site-footer"
import { SiteHeader } from "./site-header"

// A test has no Next.js router, so a plain link stands in for next/link.
vi.mock("next/link", () => ({
  default: ({ children, ...rest }: ComponentProps<"a">) => <a {...rest}>{children}</a>,
}))

describe("the shell", () => {
  it("has a header whose one link goes home and is named for the store", () => {
    const html = renderToStaticMarkup(<SiteHeader />)

    expect(html).toMatch(/^<header\b/)
    expect(html.match(/<a\b[^>]*>/g)).toEqual([
      expect.stringMatching(/href="\/".*aria-label="artisankatha, home"/),
    ])
  })

  it("has a footer that names Nanritam, SPECTRA's GSTIN and the currency", () => {
    const html = renderToStaticMarkup(<SiteFooter />)

    expect(html).toMatch(/^<footer\b/)
    expect(html).toContain("Nanritam. GSTIN 19ACZFS8610F1ZG (SPECTRA). Prices in rupees.")
  })
})
