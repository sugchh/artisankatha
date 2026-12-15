// @ts-expect-error slice 46: the policies and Help link WhatsApp from the business record
import { BUSINESS, whatsAppHref } from "@artisankatha/shared"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { Markdown } from "./markdown"

// The Markdown body (04 E.4.11, E.1): rendered as prose on the tokens, with
// raw HTML dropped, an image rendered as its alt text alone, and links kept
// only on the allowlist (http, https, mailto, tel, a path or fragment on
// this site), so the static CSP holds whatever a content file says; a link
// wider than its line breaks rather than running past it (ADR-191).
//
// The old repo's test. Its four cases of the business values a policy writes wait for the policies
// (slice 46), and PostBody's cases come with the Blog (slice 70).

const render = (body: string) => renderToStaticMarkup(<Markdown body={body} />)

describe("Markdown", () => {
  it("renders paragraphs, headings and lists as prose on the tokens", () => {
    const markup = render("## Making\n\nThe stitch runs.\n\n- one\n- two\n")
    expect(markup).toContain(
      '<h2 id="making" class="mt-12 scroll-mt-6 text-h2 text-kajal first:mt-0">Making</h2>'
    )
    expect(markup).toContain(
      '<p class="mt-4 max-w-measure text-body text-kajal first:mt-0">The stitch runs.</p>'
    )
    expect(markup).toMatch(
      /<ul class="[^"]*list-disc[^"]*">\s*<li class="mt-2 first:mt-0">one<\/li>/
    )
  })

  it("keeps a link's address only on the allowlist, and never a script or a protocol-relative one", () => {
    const markup = render(
      [
        "[page](https://example.org/p)",
        "[plain](http://example.org/q)",
        "[mail](mailto:hi@example.org)",
        "[call](tel:+919876543210)",
        "[here](/about)",
        "[there](#sources)",
        "[bad](javascript:alert(1))",
        "[elsewhere](//evil.example)",
        "[chat](xmpp:someone@example.org)",
      ].join(" ")
    )
    expect(markup).toContain(
      '<a href="https://example.org/p" class="font-bold wrap-anywhere">page</a>'
    )
    expect(markup).toContain(
      '<a href="http://example.org/q" class="font-bold wrap-anywhere">plain</a>'
    )
    expect(markup).toContain(
      '<a href="mailto:hi@example.org" class="font-bold wrap-anywhere">mail</a>'
    )
    expect(markup).toContain('<a href="tel:+919876543210" class="font-bold wrap-anywhere">call</a>')
    expect(markup).toContain('<a href="/about" class="font-bold wrap-anywhere">here</a>')
    expect(markup).toContain('<a href="#sources" class="font-bold wrap-anywhere">there</a>')
    expect(markup).toContain('<a class="font-bold wrap-anywhere">bad</a>')
    expect(markup).toContain('<a class="font-bold wrap-anywhere">elsewhere</a>')
    expect(markup).toContain('<a class="font-bold wrap-anywhere">chat</a>')
    expect(markup).not.toContain("javascript:")
    expect(markup).not.toContain("evil.example")
  })

  it.skip("slice 46: writes a :setting directive as the business record's value (04 E.4.11)", () => {
    const markup = render(
      'Delivery is :setting{key="shipping.flat_fee"} below :setting{key="shipping.free_threshold"}, and returns run :setting{key="returns.window_days"} days.'
    )
    expect(markup).toContain("Delivery is ₹99 below ₹1,500, and returns run 7 days.")
  })

  it.skip("slice 46: writes a contact setting as its link: an email to mail, a phone to call, WhatsApp to chat", () => {
    const markup = render(
      'Write to :setting{key="support.email"}, call :setting{key="support.phone"} or message :setting{key="support.whatsapp"}.'
    )
    // @ts-expect-error slice 46 brings the shopper's contacts to the business record
    const { email, phone, whatsapp } = BUSINESS.support
    expect(markup).toContain(
      `<a href="mailto:${encodeURI(email)}" class="font-bold wrap-anywhere">${email}</a>`
    )
    expect(markup).toContain(`<a href="tel:${encodeURI(phone)}" class="font-bold wrap-anywhere">`)
    expect(markup).toContain(`<a href="${whatsAppHref(whatsapp)}" class="font-bold wrap-anywhere">`)
  })

  it.skip("slice 46: draws the delivery fees from the business record where ::delivery-fees stands (05 §7.29)", () => {
    const markup = render("Fees:\n\n::delivery-fees\n")
    expect(markup).toMatch(/Bags under ₹1,500<\/dt>\s*<dd[^>]*>₹99<\/dd>/)
    expect(markup).toMatch(/Bags of ₹1,500 and more<\/dt>\s*<dd[^>]*>Free<\/dd>/)
    expect(markup).toMatch(
      /Cash on delivery on bags up to ₹5,000<\/dt>\s*<dd[^>]*>No extra fee<\/dd>/
    )
  })

  it.skip("slice 46: draws what can and cannot be returned where ::return-kinds stands, each a word as well as a mark", () => {
    const markup = render("::return-kinds\n")
    expect(markup).toContain("Ready-to-send pieces")
    expect(markup).toContain(
      "Within 7 days of delivery, with a free pickup, unless the piece&#x27;s page says otherwise."
    )
    expect(markup).toContain("A damaged or wrong piece")
    expect(markup).toContain("Made-to-order pieces")
    expect(markup).toMatch(/<span class="sr-only">Not returnable: <\/span>Made-to-order pieces/)
  })

  it("drops raw HTML, leaving only its text, and renders an image as its alt text", () => {
    const markup = render(
      "Before <script>alert(1)</script> after.\n\n![A stitch](https://media.example/x.webp)\n"
    )
    expect(markup).not.toContain("<script")
    expect(markup).toContain("Before alert(1) after.")
    expect(markup).not.toContain("<img")
    expect(markup).not.toContain("media.example")
    expect(markup).toContain(">A stitch</p>")
  })
})
