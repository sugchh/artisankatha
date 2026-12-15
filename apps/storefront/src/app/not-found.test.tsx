import type { ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import type { UrlObject } from "node:url"
import { describe, expect, it, vi } from "vitest"

import NotFound from "./not-found"

// The not-found page's ways on, drawn without a read. Its newest pieces stream in after them, and
// the shell's browser test reads those. The old store tests this page in the browser alone.

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: Omit<ComponentProps<"a">, "href"> & { href: UrlObject }) => (
    <a href={href.pathname ?? ""} {...rest}>
      {children}
    </a>
  ),
}))
vi.mock("@/lib/data/pieces", () => ({ readNewest: () => new Promise(() => {}) }))

describe("the not-found page", () => {
  it("leads to the newest pieces and to the crafts, then on a phone to each kind of piece", () => {
    const html = renderToStaticMarkup(<NotFound />)

    expect(
      [...html.matchAll(/<a href="([^"]*)"[^>]*>([^<]*)</g)].map(([, ...link]) => link)
    ).toEqual([
      ["/shop", "New in"],
      ["/crafts", "Crafts of India"],
      ["/shop/textiles", "Textiles"],
      ["/shop/home-and-living", "Home and living"],
      ["/shop/art", "Art"],
      ["/shop/jewellery", "Jewellery"],
    ])
  })
})
