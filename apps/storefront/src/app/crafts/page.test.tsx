import type { ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { CatalogFacets } from "@/lib/catalogue"
import { craftValue, listing, photo } from "@/lib/catalogue.fixtures"
import { readCatalog } from "@/lib/data/pieces"

import CraftsPage, { metadata } from "./page"

// The crafts index as the server draws it, with the catalogue's read stubbed and the five content
// files read as they ship. The old CraftIndexSection cases of sections.test.tsx, over the approved
// design: no figures and one place a craft (Issue 263), each craft a row with its photograph first
// (the canvas "Crafts of India, redesigned", 16 December 2026).

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: Omit<ComponentProps<"a">, "href"> & { href: string | { pathname?: string } }) => (
    <a href={typeof href === "string" ? href : href.pathname} {...rest}>
      {children}
    </a>
  ),
}))
// getImageProps reads the build's image settings, which a test doesn't have: a stand-in hands back
// what it was asked for.
vi.mock("next/image", () => ({ getImageProps: (asked: object) => ({ props: asked }) }))
vi.mock("next/cache", () => ({ cacheLife: () => {} }))
vi.mock("@/lib/env", () => ({ env: () => ({ public: { siteUrl: "https://artisankatha.test" } }) }))
vi.mock("@/lib/data/pieces", () => ({ readCatalog: vi.fn() }))

const read = vi.mocked(readCatalog)

/** The stall's first page, as far as the crafts index reads it: its craft facet. */
const answer = (...craft: CatalogFacets["craft"]) =>
  listing([], { total: 73, facets: { craft, type: [], price: [] } })

const render = async () => renderToStaticMarkup(await CraftsPage())

beforeEach(() => {
  read.mockReset()
})

describe("the crafts index", () => {
  it("opens with its trail, its name and what a craft's page holds", async () => {
    read.mockResolvedValue(answer(craftValue("kantha", 35)))
    const markup = await render()
    const trail = markup.match(/<nav aria-label="Breadcrumb".*?<\/nav>/)?.[0] ?? ""

    expect(trail).toMatch(/<a[^>]*href="\/"[^>]*>Home<\/a>/)
    expect(trail).toMatch(/<li[^>]*aria-current="page"[^>]*>Crafts of India<\/li>/)
    expect(markup).toContain(
      '{"@type":"ListItem","position":2,"name":"Crafts of India","item":"https://artisankatha.test/crafts"}'
    )
    expect(markup).toMatch(/<h1[^>]*>Crafts of India<\/h1>/)
    expect(markup).toContain(
      "Each craft has its own page, with its story and every piece we have of it."
    )
    // Each row counts its own pieces, so the page states no figure of its own.
    expect(markup).not.toContain("<dl")
  })

  it("draws every craft with pieces for sale as a row, in the answer's order, with its place, count, summary and photograph", async () => {
    read.mockResolvedValue(
      answer(craftValue("pattachitra", 1), craftValue("kantha", 35), craftValue("dokra", 11))
    )
    const markup = await render()

    expect(markup.match(/href="\/crafts\/[a-z-]+"/g)).toEqual([
      'href="/crafts/pattachitra"',
      'href="/crafts/kantha"',
      'href="/crafts/dokra"',
    ])
    // One h2 a craft, in English alone: its own page alone names it in its script.
    expect(markup.match(/<h2[^>]*>/g)).toHaveLength(3)
    expect(markup).toContain(">Kantha</a></h2>")
    expect(markup).not.toContain('lang="bn"')
    expect(markup).toContain("Paschim Medinipur, West Bengal")
    expect(markup).not.toContain("Odisha")
    expect(markup).toMatch(/<p[^>]*font-bold[^>]*><span>See <span>35 pieces<\/span><\/span>/)
    expect(markup).toMatch(/<p[^>]*font-bold[^>]*><span>See <span>1 piece<\/span><\/span>/)
    expect(markup).toContain(
      "Embroidery in simple running stitches, traditionally worked through layers of old saris and dhotis."
    )
    // The whole page is one read of the stall.
    expect(read).toHaveBeenCalledExactlyOnceWith()
  })

  it("draws each craft as a row, its square photograph beside its name, in two columns from 1,024 px", async () => {
    read.mockResolvedValue(
      answer(craftValue("kantha", 35), craftValue("sabai", 14), craftValue("dokra", 11))
    )
    const markup = await render()
    const rows = markup.match(/<li class="relative.*?<\/li>/g) ?? []

    expect(markup).toMatch(/<ul class="[^"]*lg:grid-cols-2[^"]*">/)
    expect(rows).toHaveLength(3)
    for (const row of rows) {
      // Each row lies on a jute rule, and a rule tops each column's first row: no rule crosses the
      // gutter between the two columns.
      expect(row).toMatch(
        /^<li class="[^"]*border-b border-jute[^"]*first:border-t[^"]*lg:nth-2:border-t[^"]*">/
      )
      // 96 px on a phone, 128 px from 768 px, 160 px from 1,024 px, always square, and in pixels:
      // with the text enlarged the photograph keeps its width and the words go under it.
      expect(row).toMatch(
        /class="[^"]*aspect-square w-\[96px\] [^"]*md:w-\[128px\] [^"]*lg:w-\[160px\]"/
      )
      expect(row).toMatch(/^<li class="[^"]*flex-wrap[^"]*">/)
      expect(row).toContain('class="flex min-w-28 flex-1 basis-28 ')
      expect(row).toMatch(/<h2 class="text-h3">/)
      expect(row).not.toContain("lg:aspect-landscape")
      expect(row).not.toContain("lg:text-h1")
    }
  })

  it("shows each craft's newest piece's photograph, the first row's fetched first and the rest as they near the screen", async () => {
    read.mockResolvedValue(
      answer(
        craftValue("kantha", 35, { images: [photo("saree"), photo("older-saree")] }),
        craftValue("sabai", 14),
        craftValue("dokra", 11)
      )
    )
    const markup = await render()
    const images = markup.match(/<img[^>]*>/g) ?? []

    expect(images).toHaveLength(3)
    expect(images[0]).toContain('src="https://media.localhost/saree.webp"')
    expect(markup).not.toContain("older-saree")
    expect(images[0]).toContain('fetchPriority="high"')
    expect(images[0]).toContain('loading="eager"')
    for (const image of images.slice(1)) expect(image).toContain('loading="lazy"')
    // The card's words name the craft, so a screen reader hears nothing of its photograph.
    for (const image of images) expect(image).toContain('alt=""')
  })

  it("says what the shop says when no craft has a piece for sale, and leads home", async () => {
    read.mockResolvedValue(answer())
    const markup = await render()

    expect(markup).toMatch(/<h2[^>]*>No pieces here right now<\/h2>/)
    expect(markup).toMatch(/<a href="\/"[^>]*>Back to home<\/a>/)
  })

  it("is one page for a search engine, at its own address", () => {
    expect(metadata).toEqual({
      title: "Crafts of India",
      description:
        "The crafts with pieces in the stall, each with its place, its pieces and a page of its own.",
      alternates: { canonical: "/crafts" },
      robots: { index: true, follow: true },
    })
  })
})
