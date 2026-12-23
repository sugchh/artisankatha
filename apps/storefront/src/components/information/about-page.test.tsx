// @vitest-environment happy-dom
import { ABOUT_RELEASE_WORDS, type AboutWords } from "@artisankatha/shared"
import type { ComponentProps } from "react"
import { flushSync } from "react-dom"
import { createRoot } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { generateMetadata } from "@/app/about/page"
import { readAbout } from "@/lib/data/about"

import { AboutPage } from "./about-page"

// About as the server draws it from a saved version, or from the release's words (ADR 0175). The
// words are the operator's, plain text: nothing in them is read as Markdown or as a setting of the
// content files.

vi.mock("@/lib/data/about", () => ({ readAbout: vi.fn() }))
vi.mock("@/lib/env", () => ({ env: () => ({ public: { siteUrl: "https://artisankatha.test" } }) }))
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
vi.mock("next/image", () => ({ getImageProps: (asked: object) => ({ props: asked }) }))

const PHOTOGRAPHS = [1, 2, 3, 4, 5, 6].map((n) => ({
  url: `http://localhost:9000/static/saree-${n}.webp`,
  alt: `Saree ${n}`,
}))
const say = (words: Partial<AboutWords>, photographs = PHOTOGRAPHS) =>
  vi
    .mocked(readAbout)
    .mockResolvedValue({ words: { ...ABOUT_RELEASE_WORDS, ...words }, photographs })
const draw = async () => renderToStaticMarkup(await AboutPage())

beforeEach(() => say({}))

describe("AboutPage", () => {
  it("draws every word from the saved version", async () => {
    const places = Object.keys(ABOUT_RELEASE_WORDS)
    say(Object.fromEntries(places.map((place) => [place, `The ${place}.`])))

    const markup = await draw()

    for (const place of places) expect(markup).toContain(`>The ${place}.<`)
  })

  it("leads to the newest pieces from both buttons, each in words of its own", async () => {
    say({ first_button: "Look around", last_button: "Show me" })
    const links = [...(await draw()).matchAll(/<a href="\/shop"[^>]*>([^<]+)</g)]
    expect(links.map(([, words]) => words)).toEqual(["Look around", "Show me"])
  })

  it("draws the six photographs in their order, each with its alt text", async () => {
    const alts = [...(await draw()).matchAll(/alt="(Saree \d)"/g)].map(([, alt]) => alt)
    expect(alts).toEqual(["Saree 1", "Saree 2", "Saree 3", "Saree 4", "Saree 5", "Saree 6"])
  })

  it("draws a photograph at each place it was chosen for", async () => {
    const [chosen] = PHOTOGRAPHS
    say(
      {},
      PHOTOGRAPHS.map(({ alt }) => ({ url: chosen!.url, alt }))
    )
    // In the browser, where React says it when two of a list are the same to it.
    const said = vi.spyOn(console, "error").mockImplementation(() => {})
    const page = document.createElement("div")
    const root = createRoot(page)
    const drawn = await AboutPage()
    flushSync(() => root.render(drawn))

    expect(page.querySelectorAll("img")).toHaveLength(6)
    expect(said).not.toHaveBeenCalled()
    root.unmount()
    said.mockRestore()
  })

  it("draws no photograph while there is no saved version", async () => {
    say({}, [])
    const markup = await draw()
    expect(markup).toContain(">About the stall</h1>")
    expect(markup).not.toContain("<img")
  })

  it("draws each paragraph of the owner's words as one", async () => {
    say({ owner_text: "We sell crafts.\n\nSPECTRA writes your invoice." })
    expect(await draw()).toMatch(
      /<p[^>]*>We sell crafts\.<\/p><p[^>]*>SPECTRA writes your invoice\.<\/p>/
    )
  })

  it("draws the words as they were typed, whatever they look like", async () => {
    const odd = 'See [here](https://example.com) and :setting{key="nothing"} <b>now</b>'
    say({ title: odd, lead: odd, owner_text: odd, third_statement_text: odd, close_line: odd })
    const markup = await draw()
    expect(markup.split("[here](https://example.com)")).toHaveLength(6)
    expect(markup).not.toContain('href="https://example.com"')
    expect(markup).not.toContain("<b>")
    expect(await generateMetadata()).toMatchObject({ title: odd, description: odd })
  })

  it("greets in the operator's words with no language mark", async () => {
    say({ greeting: "Vanakkam!" })
    expect(await draw()).toMatch(/<p class="[^"]*">Vanakkam!<\/p>/)
  })
})

describe("About's search result", () => {
  it("says the title and the lead of the page", async () => {
    say({ title: "Our stall", lead: "Crafts from Bengal." })
    expect(await generateMetadata()).toEqual({
      title: "Our stall",
      description: "Crafts from Bengal.",
      alternates: { canonical: "/about" },
      robots: { index: true, follow: true },
    })
  })
})
