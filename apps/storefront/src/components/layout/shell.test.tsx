import type { ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { prerender } from "react-dom/static"
import { afterEach, describe, expect, it, vi } from "vitest"

import { SiteFooter } from "./site-footer"
import { SiteHeader } from "./site-header"

// A test has no Next.js router, so a plain link stands in for next/link.
vi.mock("next/link", () => ({
  default: ({ children, ...rest }: ComponentProps<"a">) => <a {...rest}>{children}</a>,
}))
// The header's account and bag read at request time. This test draws the header before they answer.
vi.mock("@/lib/data/account", () => ({ readHeaderAccount: vi.fn() }))
vi.mock("@/lib/data/bag", () => ({ readBagOrNone: vi.fn() }))
// The footer's last line keeps its year for a day. The test reads which lifetime it asks for.
const { cacheLife } = vi.hoisted(() => ({ cacheLife: vi.fn() }))
vi.mock("next/cache", () => ({ cacheLife }))

afterEach(() => {
  vi.useRealTimers()
})

describe("the shell", () => {
  it("has a header with the menu's button, the link home, then the account's place and the bag", () => {
    const html = renderToStaticMarkup(<SiteHeader />)

    // The menu's button comes first, closed. The drawer isn't in the page until it is opened.
    expect(html).toMatch(/^<header\b/)
    expect(html.match(/<button\b[^>]*>/g)).toEqual([
      expect.stringMatching(/aria-label="Open menu" aria-haspopup="dialog" aria-expanded="false"/),
    ])
    expect(html.indexOf('aria-label="Open menu"')).toBeLessThan(html.indexOf("<a"))
    expect(html).not.toContain('role="dialog"')
    // Before the session is read: the account's empty place, then the bag without a count.
    expect(html.match(/<a\b[^>]*>/g)).toEqual([
      expect.stringMatching(/href="\/".*aria-label="artisankatha, home"/),
      expect.stringMatching(/aria-label="Bag"/),
    ])
    expect(html).toMatch(/<span aria-hidden="true" class="[^"]*size-11[^"]*"><\/span><a\b/)
  })

  it("has a footer that names Nanritam, this year, SPECTRA's GSTIN and the currency", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date("2027-06-15T12:00:00Z"))

    // The footer's last line is an async part, so the test draws the footer as a build does. React
    // marks where one piece of text meets the next with <!-- -->, and the test reads past it.
    const { prelude } = await prerender(<SiteFooter />)
    const html = (await new Response(prelude).text()).replaceAll("<!-- -->", "")

    expect(html).toMatch(/^<footer\b/)
    expect(html).toContain("ArtisanKatha is a project of Nanritam.")
    expect(html).toContain("© 2027 Nanritam. GSTIN 19ACZFS8610F1ZG (SPECTRA). Prices in rupees.")
    // The year is read in a part that Next.js keeps for a day, so no page waits for a request.
    expect(cacheLife).toHaveBeenCalledWith("days")
  })
})
