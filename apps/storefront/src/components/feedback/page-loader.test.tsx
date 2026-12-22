import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { PageLoader } from "./page-loader"

// The loader (DESIGN.md, "The loader and empty states"; ADR 0159), as the owner drew it: the mark's
// disc and क stand still while its ring of 20 stitches sews itself round, one every tenth of a
// second from 12 o'clock.
const stitches = (markup: string) =>
  [...markup.matchAll(/<path\b[^>]*animate-sew[^>]*>/g)].map(([path]) => path)

describe("PageLoader", () => {
  it("says Loading once to a screen reader, and shows no words", () => {
    const markup = renderToStaticMarkup(<PageLoader />)

    expect(markup).toMatch(/<div role="status"[^>]*><span class="sr-only">Loading<\/span><svg/)
    expect(markup.match(/<svg\b[^>]*>/)?.[0]).toContain('aria-hidden="true"')
    expect(markup.replace(/<[^>]*>/g, "")).toBe("Loading")
  })

  it("sews the ring's 20 stitches one after another, from 12 o'clock", () => {
    const drawn = stitches(renderToStaticMarkup(<PageLoader />))

    expect(drawn).toHaveLength(20)
    expect(drawn[0]).toContain('d="M60 6.5A')
    expect(drawn.map((path) => path.match(/animation-delay:(-?[\d.]+)s/)?.[1])).toEqual(
      Array.from({ length: 20 }, (_, stitch) => String((stitch - 20) / 10))
    )
  })

  it("holds the whole ring still for a shopper who asked for less motion", () => {
    for (const path of stitches(renderToStaticMarkup(<PageLoader />)))
      expect(path).toContain("motion-reduce:animate-none")
  })

  it("carries the checkout's marker on the checkout alone, so its header is the reduced one at once", () => {
    const marked = /<div role="status" data-checkout="true"/
    expect(renderToStaticMarkup(<PageLoader checkout />)).toMatch(marked)
    expect(renderToStaticMarkup(<PageLoader />)).not.toMatch(marked)
  })
})
