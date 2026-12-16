import type { ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { prerender } from "react-dom/static"
import { afterEach, describe, expect, it, vi } from "vitest"

import { SiteFooter } from "./site-footer"
import { SiteHeader } from "./site-header"

// A test has no Next.js router, so a plain link stands in for next/link.
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: Omit<ComponentProps<"a">, "href"> & {
    href: string | { pathname: string; hash?: string }
  }) => (
    <a
      href={typeof href === "string" ? href : `${href.pathname}${href.hash ? `#${href.hash}` : ""}`}
      {...rest}
    >
      {children}
    </a>
  ),
}))
// The navigation's row reads the address from the router. Here the page is the home.
vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}))
// The header's account and bag read at request time. This test draws the header before they answer.
vi.mock("@/lib/data/account", () => ({ readHeaderAccount: vi.fn() }))
vi.mock("@/lib/data/bag", () => ({ readBagOrNone: vi.fn() }))
// The menu's crafts are read at request time too, and the drawer that shows them is closed here.
// So is the count in the search field's hint.
vi.mock("@/lib/data/pieces", () => ({
  readMenuCrafts: vi.fn(async () => []),
  readPieceCount: () => new Promise(() => {}),
}))
// The footer's last line keeps its year for a day. The test reads which lifetime it asks for.
const { cacheLife } = vi.hoisted(() => ({ cacheLife: vi.fn() }))
vi.mock("next/cache", () => ({ cacheLife }))

afterEach(() => {
  vi.useRealTimers()
})

describe("the shell", () => {
  it("has a header with the menu's button, the link home, the search and Help, then the account's place and the bag", () => {
    const html = renderToStaticMarkup(<SiteHeader />)
    // The header's first part is its row. The navigation follows it, in a landmark of its own.
    const row = html.slice(0, html.indexOf("<nav"))
    // The checkout's own parts are in it too, each hidden until the checkout is the page shown.
    const checkout = row.match(
      /<(a|div)\b[^>]*class="[^"]*\bhidden\b[^"]*data-checkout[^"]*:(?:inline-)?flex/g
    )
    const shown = row
      .replace(/<a href="\/bag" aria-label="Back to bag".*?<\/a>/, "")
      .replace(/<div class="ml-auto hidden .*$/, "")

    // The menu's button comes first, closed. The drawer isn't in the page until it is opened.
    expect(html).toMatch(/^<header\b/)
    expect(html.match(/<button\b[^>]*>/g)).toEqual([
      expect.stringMatching(/aria-label="Open menu" aria-haspopup="dialog" aria-expanded="false"/),
    ])
    expect(html.indexOf('aria-label="Open menu"')).toBeLessThan(html.indexOf("<a"))
    expect(html).not.toContain('role="dialog"')
    // Before the session is read: the account's empty place, then the bag without a count.
    expect(checkout).toHaveLength(2)
    expect(shown.match(/<a\b[^>]*>/g)).toEqual([
      expect.stringMatching(/href="\/".*aria-label="artisankatha, home"/),
      // The icon below 1,024 px, and the field from there.
      expect.stringMatching(/aria-label="Search".*\blg:hidden/),
      expect.stringMatching(/href="\/help" aria-label="Help".*\bmax-md:hidden/),
      expect.stringMatching(/aria-label="Bag"/),
    ])
    expect(row).toMatch(/<div class="hidden lg:block[^"]*"><search><form action="\/search">/)
    expect(row.indexOf("<search>")).toBeLessThan(row.indexOf('aria-label="Search"'))
    expect(row).toMatch(/<span aria-hidden="true" class="[^"]*\bh-11 [^"]*"><\/span><a\b/)
  })

  it("has the navigation under the header's row from 768 px, and the menu's button until 1,024 px", () => {
    const html = renderToStaticMarkup(<SiteHeader />)
    const nav = html.slice(html.indexOf("<nav"), html.indexOf("</nav>"))

    // One landmark, named Primary. Below 768 px it is hidden, and the menu holds the same links.
    expect(html.match(/<nav\b/g)).toHaveLength(1)
    expect(nav).toMatch(/^<nav aria-label="Primary" class="hidden [^"]*md:block[^"]*"/)
    expect([...nav.matchAll(/data-label="([^"]*)"/g)].map((link) => link[1])).toEqual([
      "New in",
      "Textiles",
      "Home and living",
      "Art",
      "Jewellery",
      "Crafts of India",
      "Gifts under ₹1,000",
    ])
    // The home is no item of the navigation, so nothing is marked there.
    expect(nav).not.toContain("aria-current")
    // From 1,024 px the row leads everywhere the menu does, and the menu's button leaves.
    expect(html).toMatch(/<div class="flex lg:hidden [^"]*"><button\b[^>]*aria-label="Open menu"/)
  })

  it("has a footer with Help's and the stall's links, then Nanritam, this year, SPECTRA's GSTIN and the legal links", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date("2027-06-15T12:00:00Z"))

    // The footer's last line is an async part, so the test draws the footer as a build does. React
    // marks where one piece of text meets the next with <!-- -->, and the test reads past it.
    const { prelude } = await prerender(<SiteFooter />)
    const html = (await new Response(prelude).text()).replaceAll("<!-- -->", "")

    expect(html).toMatch(/^<footer\b/)
    expect(html).toContain("ArtisanKatha is a project of Nanritam.")
    expect(html).toContain(">Phir milenge!</p>")
    expect(
      [...html.matchAll(/<nav\b[^>]*>(?:<h2[^>]*>([^<]*))?/g)].map(([, name]) => name)
    ).toEqual(["Help", "The stall", undefined])
    expect([...html.matchAll(/<a href="([^"]*)"/g)].map(([, href]) => href)).toEqual([
      "/",
      "/policies/delivery-and-returns",
      "/policies/cash-on-delivery",
      "/help#wheres-my-order",
      "/help",
      "/crafts",
      "/about",
      "/policies/terms",
      "/policies/grievance",
    ])
    expect(html).toContain("© 2027 Nanritam. GSTIN 19ACZFS8610F1ZG (SPECTRA). Prices in rupees.")
    // The year is read in a part that Next.js keeps for a day, so no page waits for a request.
    expect(cacheLife).toHaveBeenCalledWith("days")
  })
})
