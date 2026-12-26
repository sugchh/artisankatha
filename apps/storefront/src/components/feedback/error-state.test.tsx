import type { ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import { ErrorState } from "./error-state"

// Something went wrong (05 §8.17; boards 4.22, 6.26), rendered as a route's error page. No journey
// can make a route fail on the browser tests' stack, so the page's words and ways are read here.

// A test has no Next.js router, so a plain link stands in for next/link.
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: Omit<ComponentProps<"a">, "href"> & { href: string | { pathname: string } }) => (
    <a href={typeof href === "string" ? href : href.pathname} {...rest}>
      {children}
    </a>
  ),
}))

const error = Object.assign(new Error("render failed"), { digest: "123" })
const routeError = renderToStaticMarkup(<ErrorState error={error} retry={() => {}} />)
const text = (markup: string) =>
  markup
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ")

describe("a route's error page", () => {
  it("says what happened in plain words and that it was nothing the shopper did", () => {
    expect(routeError).toMatch(/<h1[^>]*>Something went wrong on our side<\/h1>/)
    expect(text(routeError)).toContain(
      "This page didn't load, and it's nothing you did. Please try again in a moment."
    )
  })

  it("tries again with the page's one haldi button, and goes home in outline", () => {
    expect(routeError).toMatch(
      /<button type="button" class="[^"]*bg-haldi[^"]*"[^>]*>.*Try again<\/button>/
    )
    expect(routeError).toMatch(/<a [^>]*href="\/"[^>]*>Go to the home page<\/a>/)
    expect(routeError.match(/bg-haldi /g)).toHaveLength(1)
  })

  it("asks at every width whether the shopper was paying and points to the email (board 6.26, ADR 0204)", () => {
    expect(text(routeError)).toContain(
      "Were you paying? Check your email before you pay again. If your payment reached us, we'll email you about it."
    )
    const [, notice] = /<div class="([^"]*)"><div data-slot="notice"/.exec(routeError)!
    expect(notice).not.toContain("hidden")
  })

  it("gives the hours someone answers from the business record, and Help", async () => {
    const { BUSINESS } = await import("@artisankatha/shared")
    expect(text(routeError)).toContain(`We answer from ${BUSINESS.support.hours}. Help and contact`)
    expect(routeError).toMatch(/<a [^>]*href="\/help"[^>]*>Help and contact<\/a>/)
  })

  it("marks its frame, so the shell hides the announcement bar", () => {
    expect(routeError).toMatch(/^<div data-route-error="true" class=/)
  })
})

describe("the root error page", () => {
  it.skip("slice 23: has the message, Try again and the phone's notice, without the ways the failed layout would have handed down", () => {
    // The root layout reads nothing from Medusa until the header shows the bag's count, so no
    // global-error.tsx renders this yet.
    const rootError = routeError
    expect(rootError).toContain("Something went wrong on our side")
    expect(rootError).toContain("Try again")
    expect(text(rootError)).toContain("Were you paying?")
    expect(rootError).not.toContain("<a ")
    expect(rootError).not.toContain("We answer")
  })
})
