import type { ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { CartResponse, toBag } from "@/lib/bag"
import { connection } from "next/server"

import { readBagOrNone } from "@/lib/data/cart"
import { readHeaderAccount } from "@/lib/data/account"

import { SessionLinks, SessionLinksContent } from "./session-links"

// The header's account link and bag (04 T5.3, E.4.9; 05 §7.22; ADR-252,
// ADR-323): icons alone at every width, each named for a screen reader. The
// bag is a 24px outline with no fill and no edge; while it holds pieces a
// haldi badge counts them, and the link's name says the count ("Bag, 2
// pieces"), never a live region. At every width the account is the person
// outline, named "Sign in", or once signed in the neem disc with the first
// name's initial, or the outline with a neem tick for an account with no
// first name, named "Account". Both are one request-time section whose
// fallback holds the same boxes, the account's an empty place that never
// says Sign in, so the header does not move when it arrives. The readers
// are stubbed; the count after an add, and on the next page, is the
// end-to-end tier's.

vi.mock("lucide-react", () => ({
  CheckIcon: (props: ComponentProps<"svg">) => <svg data-icon="check" {...props} />,
  ShoppingBagIcon: (props: ComponentProps<"svg">) => <svg data-icon="bag" {...props} />,
  UserRoundIcon: (props: ComponentProps<"svg">) => <svg data-icon="person" {...props} />,
}))
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: Omit<ComponentProps<"a">, "href"> & { href: { pathname: string } }) => (
    <a href={href.pathname} {...rest}>
      {children}
    </a>
  ),
}))
vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }))
vi.mock("@/lib/data/cart", () => ({ readBagOrNone: vi.fn() }))
vi.mock("@/lib/data/account", () => ({ readHeaderAccount: vi.fn() }))

const bag = vi.mocked(readBagOrNone)
const account = vi.mocked(readHeaderAccount)

const bagOf = (...quantities: number[]) =>
  toBag(
    CartResponse.parse({
      cart: {
        id: "cart_1",
        completed_at: null,
        original_item_total: 0,
        item_total: 0,
        shipping_total: 0,
        total: 0,
        items: quantities.map((quantity, index) => ({
          id: `line_${index}`,
          title: "Standard",
          variant_id: `variant_${index}`,
          product_handle: "kantha-stole",
          product_title: "Kantha stole in indigo",
          quantity,
          unit_price: 0,
          total: 0,
        })),
      },
    }).cart
  )

const slot = async () => renderToStaticMarkup(await SessionLinksContent())
const shell = () => renderToStaticMarkup(<SessionLinks />)
const bagLink = (markup: string) => markup.slice(markup.indexOf('<a href="/bag"'))
const accountLink = (markup: string) => markup.slice(0, markup.indexOf('<a href="/bag"'))
/** What a sighted shopper reads: the words outside aria-hidden parts, none for an icon alone. */
const shownWords = (markup: string) =>
  markup.replace(/<(\w+)[^>]* aria-hidden="true"[^>]*>.*?<\/\1>/g, "").replace(/<[^>]+>/g, "")
const classOf = (markup: string) => markup.match(/^<\w+ [^>]*class="([^"]*)"/)?.[1]

beforeEach(() => {
  bag.mockReset()
  account.mockReset()
  account.mockResolvedValue(null)
  vi.mocked(connection).mockClear()
})

describe("the header's bag link", () => {
  it("is the bag outline alone, named Bag, for a shopper without a bag and for an empty one", async () => {
    for (const none of [null, bagOf()]) {
      bag.mockResolvedValue(none)
      const link = bagLink(await slot())
      expect(link).toMatch(/^<a href="\/bag"[^>]* aria-label="Bag"/)
      expect(link).toContain('data-icon="bag"')
      expect(link).not.toMatch(/bg-haldi|border-sutli/)
      expect(link.replace(/<[^>]+>/g, "")).toBe("")
    }
  })

  it("counts every piece in a haldi badge on the outline, named Bag, 2 pieces", async () => {
    bag.mockResolvedValue(bagOf(1, 1))
    const link = bagLink(await slot())
    expect(link).toMatch(/^<a href="\/bag"[^>]* aria-label="Bag, 2 pieces"/)
    expect(classOf(link)).not.toMatch(/bg-haldi|border-sutli/)
    expect(link).toMatch(
      /<span aria-hidden="true" class="[^"]*\bbg-haldi\b[^"]*\btext-kajal\b[^"]*">2<\/span>/
    )
    expect(link.replace(/<[^>]+>/g, "")).toBe("2")
  })

  it("names one piece in the singular, and counts a line's quantity", async () => {
    bag.mockResolvedValue(bagOf(1))
    expect(bagLink(await slot())).toContain('aria-label="Bag, 1 piece"')
    bag.mockResolvedValue(bagOf(3, 1))
    expect(bagLink(await slot())).toContain('aria-label="Bag, 4 pieces"')
  })

  it("waits for the request before it reads the cookie, so no prefetch renders the count", async () => {
    // A section that reads a cookie straight away makes every route's
    // prefetched shell the shopper's own: a server render and a cart read
    // for each route a page links to, and a prefetch of the bag page that
    // renders the bag and brings its script chunk into every page's first
    // load (04 E.1, E.8; ADR-115).
    bag.mockResolvedValue(bagOf(1))
    await slot()
    expect(connection).toHaveBeenCalledTimes(1)
    expect(vi.mocked(connection).mock.invocationCallOrder[0]).toBeLessThan(
      bag.mock.invocationCallOrder[0]!
    )
    expect(vi.mocked(connection).mock.invocationCallOrder[0]).toBeLessThan(
      account.mock.invocationCallOrder[0]!
    )
  })

  it("is never a live region, so no bare number is read out", async () => {
    bag.mockResolvedValue(bagOf(2))
    expect(bagLink(await slot())).not.toMatch(/aria-live|role="status"/)
  })
})

describe("the header's account link", () => {
  it("is the person outline, named Sign in, to Sign in, without a session", async () => {
    bag.mockResolvedValue(null)
    const link = accountLink(await slot())
    expect(link).toMatch(/^<a href="\/login"[^>]* aria-label="Sign in"/)
    expect(link).toContain('data-icon="person"')
    expect(link).not.toContain('data-icon="check"')
    expect(link.replace(/<[^>]+>/g, "")).toBe("")
  })

  it("is an empty place in the shell, with no link, words or icon, so a signed-in shopper never reads Sign in", () => {
    const place = accountLink(shell())
    expect(place).toMatch(/^<span aria-hidden="true" class="[^"]+"><\/span>$/)
    expect(place).not.toContain("<a ")
    expect(place).not.toContain("data-icon")
    expect(place).not.toContain("Sign in")
  })

  it("is the neem disc with the first name's initial once signed in, named Account, to the account", async () => {
    bag.mockResolvedValue(null)
    account.mockResolvedValue({ initial: "A", firstName: "Asha" })
    const link = accountLink(await slot())
    expect(link).toMatch(/^<a href="\/account"[^>]* aria-label="Account"/)
    expect(link).toMatch(
      /<span aria-hidden="true" class="[^"]*\bbg-neem\b[^"]*\bfont-bold\b[^"]*\btext-cotton\b[^"]*">A<\/span>/
    )
    expect(link).not.toContain('data-icon="person"')
  })

  it("is the person outline with a neem tick for an account with no first name, named Account", async () => {
    bag.mockResolvedValue(null)
    account.mockResolvedValue({ initial: null, firstName: null })
    const link = accountLink(await slot())
    expect(link).toMatch(/^<a href="\/account"[^>]* aria-label="Account"/)
    expect(link).toContain('data-icon="person"')
    expect(link).toMatch(
      /<span aria-hidden="true" class="[^"]*\bbg-neem\b[^"]*"><svg data-icon="check"/
    )
    expect(link.replace(/<[^>]+>/g, "")).toBe("")
  })

  it("shows at every width, drawn as the bag is, beside the search and the bag on a phone too", async () => {
    bag.mockResolvedValue(null)
    for (const reading of [
      null,
      { initial: "A", firstName: "Asha" },
      { initial: null, firstName: null },
    ]) {
      account.mockResolvedValue(reading)
      const read = await slot()
      expect(classOf(accountLink(read))).toBe(classOf(bagLink(read)))
    }
  })
})

describe("the header's request-time section", () => {
  it("shows no words beside its icons, whatever it reads", async () => {
    bag.mockResolvedValue(bagOf(2))
    for (const reading of [
      null,
      { initial: "A", firstName: "Asha" },
      { initial: null, firstName: null },
    ]) {
      account.mockResolvedValue(reading)
      expect(shownWords(await slot())).toBe("")
    }
  })

  it("holds the same boxes in the shell, so the header does not move when the session and the bag arrive", async () => {
    bag.mockResolvedValue(bagOf(2))
    const fallback = shell()
    // The account's empty place is the link's box alone: its size, with no
    // fill, edge or pointer wash, since there is nothing in it to press.
    const place = classOf(accountLink(fallback))!.split(" ")
    expect(place).toContain("size-11")
    for (const reading of [
      null,
      { initial: "A", firstName: "Asha" },
      { initial: null, firstName: null },
    ]) {
      account.mockResolvedValue(reading)
      const read = await slot()
      expect(classOf(accountLink(read))!.split(" ")).toEqual(expect.arrayContaining(place))
      expect(classOf(bagLink(read))).toBe(classOf(bagLink(fallback)))
    }
  })
})
