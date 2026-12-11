import type { ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import type { UrlObject } from "node:url"
import { describe, expect, it, vi } from "vitest"

import { CRUMBS } from "./navigation"
import { PageBreadcrumb } from "./page-breadcrumb"

// A page's trail (DESIGN.md, Breadcrumbs). The store's own file: the old store tests its trail
// through its listing page's tests, which come in round 3 (ADR 0052).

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

vi.mock("@/lib/env", () => ({ env: () => ({ public: { siteUrl: "https://artisankatha.test" } }) }))

const TEXTILES = { name: "Textiles", path: "/shop/textiles" }

describe("a page's trail", () => {
  it("is one landmark named Breadcrumb, holding an ordered list and the phone's link", () => {
    const markup = renderToStaticMarkup(
      <PageBreadcrumb trail={[CRUMBS.home, CRUMBS.shop]} page={TEXTILES} />
    )

    expect(markup.match(/<nav\b/g)).toHaveLength(1)
    expect(markup).toMatch(/^<nav aria-label="Breadcrumb"/)
    expect(markup).toMatch(/<ol[^>]*class="hidden[^"]*md:flex"/)
    expect(markup).toMatch(/<a[^>]*data-slot="breadcrumb-back"[^>]*class="[^"]*md:hidden"/)
  })

  it("links each parent, follows each with a chevron a screen reader skips, and marks the page shown", () => {
    const markup = renderToStaticMarkup(
      <PageBreadcrumb trail={[CRUMBS.home, CRUMBS.shop]} page={TEXTILES} />
    )
    const list = markup.match(/<ol.*<\/ol>/)?.[0] ?? ""

    expect(
      [...list.matchAll(/<a[^>]*href="([^"]*)"[^>]*>([^<]*)<\/a>/g)].map((m) => m.slice(1))
    ).toEqual([
      ["/", "Home"],
      ["/shop", "All pieces"],
    ])
    expect(list.match(/<svg[^>]*aria-hidden="true"/g)).toHaveLength(2)
    expect(list).toMatch(/<li[^>]*aria-current="page"[^>]*>Textiles<\/li>/)
    // The page shown is words, never a link.
    expect(list).not.toContain('href="/shop/textiles"')
  })

  it("ends at the parent, with no chevron after it, on a page whose h1 names it", () => {
    const list =
      renderToStaticMarkup(<PageBreadcrumb trail={[CRUMBS.home, CRUMBS.shop]} />).match(
        /<ol.*<\/ol>/
      )?.[0] ?? ""

    expect(list).not.toContain("aria-current")
    expect(list.match(/<svg\b/g)).toHaveLength(1)
    expect(list).toMatch(/All pieces<\/a><\/li><\/ol>$/)
  })

  it("gives a phone the nearest parent alone, read out as the way back", () => {
    const markup = renderToStaticMarkup(
      <PageBreadcrumb trail={[CRUMBS.home, CRUMBS.shop]} page={TEXTILES} />
    )
    const back = markup.match(/<a[^>]*data-slot="breadcrumb-back".*?<\/a>/)?.[0] ?? ""

    expect(back).toMatch(/href="\/shop"/)
    expect(back).toMatch(/<span class="sr-only">Back to <\/span>All pieces/)
  })

  // The trail a shopper reads is the one a search engine reads (ADR 0104).
  it("states the same steps as a BreadcrumbList after the landmark, the page shown included", () => {
    const markup = renderToStaticMarkup(
      <PageBreadcrumb trail={[CRUMBS.home, CRUMBS.shop]} page={TEXTILES} />
    )
    const data = markup.match(/<\/nav><script type="application\/ld\+json">(.*)<\/script>$/)?.[1]

    expect(JSON.parse(data ?? "null")).toEqual({
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: "https://artisankatha.test/" },
        {
          "@type": "ListItem",
          position: 2,
          name: "All pieces",
          item: "https://artisankatha.test/shop",
        },
        {
          "@type": "ListItem",
          position: 3,
          name: "Textiles",
          item: "https://artisankatha.test/shop/textiles",
        },
      ],
    })
  })
})
