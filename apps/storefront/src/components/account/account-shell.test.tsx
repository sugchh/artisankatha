import type { ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import { AccountShell } from "./account-shell"

// The account's frame (04 E.4.9; ADR-226, ADR-324), rendered as the server
// renders it round an account page: the nav naming the three pages, the
// current one marked, and one Sign out, the sidebar's, before the page's
// content, so no account page ends with it.

vi.mock("lucide-react", () => {
  const icon = (props: ComponentProps<"svg">) => <svg {...props} />
  return { LogOutIcon: icon, MapPinIcon: icon, ShoppingBagIcon: icon, UserRoundIcon: icon }
})
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: ComponentProps<"a">) => (
    <a href={String(href)} {...rest}>
      {children}
    </a>
  ),
}))
vi.mock("@/lib/actions/account", () => ({ signOut: "/sign-out" }))

// The sidebar's Sign out leads with its icon, as the nav's links do (ADR 0136).
const SIGN_OUT =
  /<form action="\/sign-out"><button type="submit"[^>]*>(?:<svg[^>]*><\/svg>)?Sign out<\/button><\/form>/g

describe("AccountShell", () => {
  it("names the account's three pages, the current one marked", () => {
    const markup = renderToStaticMarkup(
      <AccountShell current="addresses">
        <h1>Addresses</h1>
      </AccountShell>
    )

    expect(markup).toMatch(/<a href="\/account"[^>]*>.*Orders<\/a>/)
    expect(markup).toMatch(/<a href="\/account\/addresses" aria-current="page"[^>]*>.*Addresses/)
    expect(markup).toMatch(/<a href="\/account\/details"[^>]*>.*Your details<\/a>/)
  })

  it("marks the section, not the page, on a page inside it: an order's or an address's", () => {
    const markup = renderToStaticMarkup(
      <AccountShell current="addresses" within>
        <h1>Edit the address</h1>
      </AccountShell>
    )

    expect(markup).toMatch(/<a href="\/account\/addresses" aria-current="true"[^>]*>.*Addresses/)
    expect(markup).not.toContain('aria-current="page"')
  })

  it("offers one Sign out, before the page's content, so the page does not end with it", () => {
    const markup = renderToStaticMarkup(
      <AccountShell current="orders">
        <h1>Your orders</h1>
        <p>The last line of the page.</p>
      </AccountShell>
    )

    expect(markup.match(SIGN_OUT)).toHaveLength(1)
    expect(markup.indexOf("Sign out")).toBeLessThan(markup.indexOf("<h1>Your orders</h1>"))
  })
})
