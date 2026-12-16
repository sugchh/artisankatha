import { BUSINESS, whatsAppHref } from "@artisankatha/shared"
import type { ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import { factRow, factTerm, factValue } from "@/lib/layout"
import { phoneText } from "@/lib/seller"

import { HelpPage } from "./help-page"
import { PolicyPage, policyMetadata } from "./policy-page"

// Help and the policies, drawn from the release's own content files and the business record as the
// server draws them. The old store's test; Privacy's cases come with its page (slice 78).

vi.mock("next/cache", () => ({ cacheLife: () => {} }))
vi.mock("@/lib/env", () => ({ env: () => ({ public: { siteUrl: "https://artisankatha.test" } }) }))
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: Omit<ComponentProps<"a">, "href"> & {
    href: string | { pathname?: string; hash?: string }
  }) => (
    <a
      href={
        typeof href === "string"
          ? href
          : `${href.pathname ?? ""}${href.hash ? `#${href.hash}` : ""}`
      }
      {...rest}
    >
      {children}
    </a>
  ),
}))

const { support, grievance_officer: officer } = BUSINESS

describe("HelpPage", () => {
  const render = async () => renderToStaticMarkup(await HelpPage())

  it("asks the shopper to ask above its title, and gives the hours in one line under the lead", async () => {
    const markup = await render()
    expect(markup).toMatch(
      /<p lang="hi-Latn"[^>]*>Poochhiye ji!<\/p><h1[^>]*>Help and contact<\/h1>/
    )
    // A clock and one sentence, no panel.
    expect(markup).toMatch(
      new RegExp(`<svg[^>]*lucide-clock[^>]*>.*?</svg>We answer from ${support.hours}\\.</p>`)
    )
    expect(markup).not.toContain("Support hours")
  })

  it("heads the channels and the questions as the board does", async () => {
    const markup = await render()
    expect(markup).toContain(
      '<h2 id="channels-heading" class="text-h2 text-kajal">Ways to reach us</h2>'
    )
    expect(markup).toMatch(/<h2 id="questions-heading"[^>]*>Common questions<\/h2>/)
    expect(markup).not.toContain("Write, message or call")
    expect(markup).not.toContain("Before you write")
  })

  it("offers the three channels from the business record, each with its action, and no contact form", async () => {
    const markup = await render()
    expect(markup).toContain(`href="${whatsAppHref(support.whatsapp)}"`)
    expect(markup).toContain(`href="mailto:${support.email}"`)
    expect(markup).toContain(`href="tel:${support.phone}"`)
    for (const action of ["WhatsApp us", "Email us", "Call us"]) expect(markup).toContain(action)
    // The number on one line: no-break spaces, so a line never ends inside it.
    expect(markup).toContain(phoneText(support.phone))
    expect(phoneText(support.phone)).toMatch(/^\+91\u00a0\d{5}\u00a0\d{5}$/)
    expect(markup).not.toContain("<form")
    expect(markup).not.toContain("<textarea")
  })

  it("answers its questions as cards, Where's my order? first and open under its anchor", async () => {
    const markup = await render()
    const questions = [...markup.matchAll(/<details id="([a-z-]+)"( open="")?/g)]
    expect(questions.map(([, anchor]) => anchor)).toEqual([
      "wheres-my-order",
      "when-will-my-order-reach-me",
      "what-does-delivery-cost",
      "can-i-pay-cash-on-delivery",
      "how-do-i-return-a-piece",
      "can-i-cancel-my-order",
      "do-you-deliver-outside-india",
    ])
    expect(questions.map(([, , open]) => open !== undefined)).toEqual([
      true,
      false,
      false,
      false,
      false,
      false,
      false,
    ])
    expect(markup).toContain("₹99 on bags under ₹1,500, and nothing from ₹1,500 up.")
    // One name for all seven, so the browser keeps one open at a time (the owner's choice).
    expect(markup.match(/<details [^>]*name="questions"/g)).toHaveLength(7)
  })

  it("names the seller and the grievance officer from the business record, and names no nodal officer, whom the Rules ask of a company alone", async () => {
    const markup = await render()
    expect(markup).toContain(
      `<div class="${factRow} gap-x-4"><dt class="${factTerm}">Legal name</dt><dd class="${factValue}">${BUSINESS.legal_name}, under Nanritam</dd></div>`
    )
    // The owner's answer of 15 December 2026: SPECTRA, with no kind of body (ADR 0125).
    expect(markup).toMatch(
      /<dt[^>]*>Trading as<\/dt><dd[^>]*>ArtisanKatha, a project of Nanritam<\/dd>/
    )
    expect(markup).not.toMatch(/partnership/i)
    expect(markup).toContain(`>${BUSINESS.gstin}</dd>`)
    expect(markup).toContain(`${officer.name}, ${officer.designation}`)
    expect(markup).toContain(`href="mailto:${officer.email}"`)
    expect(markup).toMatch(
      /<dt[^>]*>Address<\/dt><dd[^>]*>88A\/1 Bosepukor Road, Kolkata, West Bengal 700042<\/dd>/
    )
    expect(markup).toContain(
      "We acknowledge a complaint within 48 hours and resolve it within one month."
    )
    expect(markup).toContain('href="/policies/grievance"')
    expect(markup).not.toContain("Nodal officer")
  })
})

describe("PolicyPage", () => {
  it("heads the prose with its title, lead and day, its trail ending at Help, and no chalk aside", async () => {
    const markup = renderToStaticMarkup(await PolicyPage({ kind: "delivery-and-returns" }))
    expect(markup).toMatch(/<h1[^>]*>Delivery and returns<\/h1>/)
    expect(markup).toContain("a free pickup if you send something back within 7 days")
    expect(markup).toMatch(/>Last updated \d{1,2} \p{L}+ \d{4}<\/p>/u)
    // The h1 names the policy, so the trail ends at Help.
    expect(markup).toMatch(
      /<a href="\/help" data-slot="breadcrumb-link"[^>]*>Help<\/a><\/li><\/ol>/
    )
    expect(markup).not.toContain('data-slot="breadcrumb-page"')
    expect(markup).not.toContain('lang="hi-Latn"')
  })

  it("anchors each section, and draws the fees and what can be returned from the record", async () => {
    const markup = renderToStaticMarkup(await PolicyPage({ kind: "delivery-and-returns" }))
    for (const anchor of [
      "delivery",
      "when-your-parcel-leaves",
      "cancelling-an-order",
      "returns",
      "refunds",
    ]) {
      expect(markup).toContain(`<h2 id="${anchor}"`)
    }
    expect(markup).toMatch(/Bags under ₹1,500<\/dt>\s*<dd[^>]*>₹99<\/dd>/)
    expect(markup).toContain("Made-to-order pieces")
  })

  it("marks the current policy in both forms of the menu, and lists every policy", async () => {
    const markup = renderToStaticMarkup(await PolicyPage({ kind: "terms" }))
    expect(markup.match(/<a href="\/policies\/terms" aria-current="page"/g)).toHaveLength(2)
    for (const path of [
      "/policies/delivery-and-returns",
      "/policies/cash-on-delivery",
      "/policies/grievance",
    ]) {
      expect(markup).toContain(`href="${path}"`)
    }
    expect(markup).toContain("You must be 18 or over to order")
    expect(markup).toContain("You need an account to order")
  })

  it("titles the page from its file and describes it in the lead's words, its settings written out, and leaves its social card to the brand card", async () => {
    const metadata = await policyMetadata("delivery-and-returns")
    expect(metadata).toMatchObject({
      title: "Delivery and returns",
      description: expect.stringContaining("send something back within 7 days"),
      alternates: { canonical: "/policies/delivery-and-returns" },
    })
    // A page's own openGraph would replace the root's, the brand card with it (ADR 0104).
    expect(metadata).not.toHaveProperty("openGraph")
  })
})
