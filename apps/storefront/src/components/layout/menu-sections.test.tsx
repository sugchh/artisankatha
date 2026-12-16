import type { ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { connection } from "next/server"

import { readHeaderAccount } from "@/lib/data/account"

import { MenuAccount, MenuAccountContent, MenuHelp } from "./menu-sections"
import { AccountMark } from "./session-links"

// The menu's account row (04 E.4.9; 05 §7.22; ADR-226, ADR-252, ADR-323),
// the menu's first row under its top row: signed out, "Sign in" to Sign in;
// signed in, the header's account mark and the first name, or "Your
// account" for an account with no first name, over "Your orders, addresses
// and details", to the account. It reads the header's account, so a session
// the backend refuses reads as signed out here too, and while the session is
// read the row is empty rather than Sign in. The reader is stubbed; the
// row's place above the navigation is the shell journey's.

vi.mock("lucide-react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("lucide-react")>()),
  CheckIcon: (props: ComponentProps<"svg">) => <svg data-icon="check" {...props} />,
  UserRoundIcon: (props: ComponentProps<"svg">) => <svg data-icon="person" {...props} />,
}))
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: Omit<ComponentProps<"a">, "href"> & { href: { pathname: string; hash?: string } }) => (
    <a href={`${href.pathname}${href.hash ? `#${href.hash}` : ""}`} {...rest}>
      {children}
    </a>
  ),
}))
vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }))
vi.mock("@/lib/data/account", () => ({ readHeaderAccount: vi.fn() }))
vi.mock("@/lib/data/bag", () => ({ readBagOrNone: vi.fn() }))
vi.mock("@/lib/data/catalog", () => ({ readCatalogOrNone: vi.fn() }))

const account = vi.mocked(readHeaderAccount)
const signedIn = { initial: "A", firstName: "Asha" }

const row = async () => renderToStaticMarkup(await MenuAccountContent())
const fallback = () => renderToStaticMarkup(<MenuAccount />)
const links = (markup: string) => [...markup.matchAll(/<a href="([^"]*)"/g)].map((link) => link[1])
/** The lines a sighted shopper reads, in order: the text outside aria-hidden parts. */
const shownLines = (markup: string) =>
  markup
    .replace(/<(\w+)[^>]* aria-hidden="true"[^>]*>.*?<\/\1>/g, "")
    .split(/<[^>]+>/)
    .filter((line) => line.trim() !== "")

beforeEach(() => {
  account.mockReset()
  vi.mocked(connection).mockClear()
})

describe("the menu's account row", () => {
  it("is Sign in, to Sign in, with the person icon, signed out", async () => {
    account.mockResolvedValue(null)
    const markup = await row()
    expect(links(markup)).toEqual(["/login"])
    expect(shownLines(markup)).toEqual(["Sign in"])
    expect(markup).toContain('data-icon="person"')
  })

  it("is the initial and the first name over what the account holds, to the account, signed in", async () => {
    account.mockResolvedValue(signedIn)
    const markup = await row()
    expect(links(markup)).toEqual(["/account"])
    expect(shownLines(markup)).toEqual(["Asha", "Your orders, addresses and details"])
    // The header's own mark, its initial drawn beside the name a screen reader hears.
    expect(markup).toContain(renderToStaticMarkup(<AccountMark account={signedIn} />))
    expect(markup).toMatch(/<span aria-hidden="true"[^>]*>A<\/span>/)
    expect(markup).not.toContain('data-icon="person"')
    expect(markup).not.toContain("Sign in")
  })

  it("is Your account for an account with no first name, or a read that failed, with the header's tick", async () => {
    account.mockResolvedValue({ initial: null, firstName: null })
    const markup = await row()
    expect(links(markup)).toEqual(["/account"])
    expect(shownLines(markup)).toEqual(["Your account", "Your orders, addresses and details"])
    expect(markup).toContain('data-icon="person"')
    expect(markup).toContain('data-icon="check"')
  })

  it("waits for the request before it reads the session, so no prefetch renders it", async () => {
    account.mockResolvedValue(null)
    await row()
    expect(connection).toHaveBeenCalledTimes(1)
    expect(vi.mocked(connection).mock.invocationCallOrder[0]).toBeLessThan(
      account.mock.invocationCallOrder[0]!
    )
  })

  it("is empty while the session is read, with no link, words or icon, never Sign in", () => {
    const markup = fallback()
    expect(links(markup)).toEqual([])
    expect(shownLines(markup)).toEqual([])
    expect(markup).not.toContain("data-icon")
    expect(markup).not.toContain("Sign in")
  })
})

// The store's own case: below 768 px the header holds no Help icon, so the menu leads there.
describe("the menu's help links", () => {
  it("lead to the policies, to the answer about an order and to Help, each with an icon, over the hours", () => {
    const markup = renderToStaticMarkup(<MenuHelp />)
    expect(markup).toMatch(
      /<section aria-labelledby="menu-help"[^>]*><h3 id="menu-help"[^>]*>Help</
    )
    expect(links(markup)).toEqual([
      "/policies/delivery-and-returns",
      "/policies/cash-on-delivery",
      "/help#wheres-my-order",
      "/help",
    ])
    expect(markup.match(/<svg/g)).toHaveLength(4)
    expect(markup).toContain(">We answer from 8 am to 8 pm IST, every day.</p>")
  })
})
