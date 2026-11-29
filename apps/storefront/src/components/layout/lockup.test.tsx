import type { ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import { Lockup } from "./lockup"

vi.mock("next/link", () => ({
  default: ({ children, ...rest }: ComponentProps<"a">) => <a {...rest}>{children}</a>,
}))

// The lockup (05 §7.39; ADR-249): one link home named "artisankatha, home",
// whose mark is hidden from assistive technology. The header, the menu and
// the footer draw the mark at 32 to 44 px, so every place takes the cut for
// 24 to 47 px: the haldi disc, a ring of 20 running stitches and the Yatra
// One क, as the canvas "ArtisanKatha brand marks" sets it.
const EVERY_PLACE = ["header", "menu", "footer"] as const

describe("Lockup", () => {
  it.each(EVERY_PLACE)("in the %s, is one link home named for the store", (place) => {
    const html = renderToStaticMarkup(<Lockup place={place} />)

    expect(html.match(/<a\b[^>]*>/g)).toEqual([
      expect.stringMatching(/href="\/".*aria-label="artisankatha, home"/),
    ])
  })

  it.each(EVERY_PLACE)("in the %s, hides the mark from assistive technology", (place) => {
    const svg = renderToStaticMarkup(<Lockup place={place} />).match(/<svg\b[^>]*>/)?.[0]

    expect(svg).toContain('aria-hidden="true"')
    expect(svg).not.toContain("role=")
  })

  it("in the header, draws the mark at 32 px on a phone and 40 px from 768 px, 10 px from the wordmark (ADR-259)", () => {
    const html = renderToStaticMarkup(<Lockup place="header" />)

    expect(html).toMatch(/<a\b[^>]*class="[^"]* md:gap-2\.5"/)
    expect(html).toContain('class="shrink-0 size-8 md:size-10"')
  })

  it.each(EVERY_PLACE)("in the %s, draws the 24 to 47 px cut: 20 stitches round the क", (place) => {
    const html = renderToStaticMarkup(<Lockup place={place} />)
    const paths = [...html.matchAll(/<path\b[^>]*>/g)].map(([path]) => path)
    const [ring, ka] = paths

    expect(html).toContain('<circle cx="60" cy="60" r="60" class="fill-haldi"></circle>')
    expect(paths).toHaveLength(2)
    expect(ring.match(/Z/g)).toHaveLength(20)
    expect(ka).toContain('transform="translate(28.07,81.56) scale(0.7658)"')
    expect(html).not.toMatch(/<text\b/)
  })
})
