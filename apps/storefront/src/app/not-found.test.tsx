import type { ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import type { UrlObject } from "node:url"
import { describe, expect, it, vi } from "vitest"

import NotFound from "./not-found"

// The not-found page's ways on, drawn without a read. Its newest pieces stream in after them, and
// the shell's browser test reads those. The old store tests this page in the browser alone.

vi.mock("next/navigation", () => ({ useRouter: vi.fn() }))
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
  it("has a search field under its words, whose button a phone leaves to its keyboard", () => {
    const html = renderToStaticMarkup(<NotFound />)

    expect(html).toContain("Search the stall, or start from one of these.")
    expect(html).toMatch(
      /<search aria-label="Search the stall"><form [^>]*action="\/search">.*<input [^>]*id="not-found-search"[^>]*>.*<button type="submit" class="[^"]*max-md:hidden">Search<\/button><\/form><\/search>/
    )
    expect(html).toContain('placeholder="Search pieces, crafts or districts"')
  })

  it("leads to the newest pieces, to the crafts and to Help, then on a phone to each kind of piece", () => {
    const html = renderToStaticMarkup(<NotFound />)

    expect(
      [...html.matchAll(/<a href="([^"]*)"[^>]*>([^<]*)</g)].map(([, ...link]) => link)
    ).toEqual([
      ["/shop", "New in"],
      ["/crafts", "Crafts of India"],
      ["/help", "Help and contact"],
      ["/shop/textiles", "Textiles"],
      ["/shop/home-and-living", "Home and living"],
      ["/shop/art", "Art"],
      ["/shop/jewellery", "Jewellery"],
    ])
  })
})
