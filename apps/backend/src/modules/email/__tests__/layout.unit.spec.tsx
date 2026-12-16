import { Text, pretty } from "react-email"

import type { EmailFrame } from "../templates/layout"
import { renderEmail, type EmailContent } from "../templates/render"

// The frame every email shares (04 D.9, 03 §3.8.4; ADR-248): a template
// supplies the subject, the preheader, the heading and its body, and the
// frame sets them under the store's mark and wordmark, over a footer with the
// support contact from the business record, rendering HTML and its plain-text
// part from one tree. The business record here is a fixture of its own, so
// the frame's tests do not follow the owner's values.

const FRAME: EmailFrame = {
  business: {
    trade_name: "ArtisanKatha",
    support: {
      email: "help@artisankatha.example",
      whatsapp: "+919876543210",
      hours: "8 am to 8 pm IST, every day",
    },
  },
  markUrl: "https://artisankatha.example/email/mark.png",
}

const CONTENT: EmailContent = {
  subject: "We've got your order 1042",
  preheader: "Order 1042: one Kantha stole, arriving by 14 October.",
  heading: "Thank you, Asha",
  body: <Text>We have your order and will pack it by Monday.</Text>,
}

const HOSTILE = `<script>alert("x")</script><img src=x onerror="alert(1)">`

describe("renderEmail", () => {
  it("wraps a template's content in the frame, as HTML and plain text", async () => {
    const email = await renderEmail(CONTENT, FRAME)

    expect(email.subject).toBe("We've got your order 1042")
    expect(await pretty(email.html)).toMatchSnapshot("html")
    expect(email.text).toMatchSnapshot("text")
  })

  it("heads every email with the mark, from the store's own domain, beside the wordmark", async () => {
    const { html, text } = await renderEmail(CONTENT, FRAME)

    const marks = html.match(/<img[^>]*>/g) ?? []
    expect(marks).toHaveLength(1)
    expect(marks[0]).toContain('src="https://artisankatha.example/email/mark.png"')
    expect(marks[0]).toContain('width="40"')
    expect(marks[0]).toContain('height="40"')
    // The wordmark beside it names the store, so the mark is not read out
    // twice, and with images blocked the header still reads once.
    expect(marks[0]).toContain('alt=""')
    expect(text.split("\n")[0]).toBe("artisankatha")
    expect(text.match(/artisankatha\b(?!\.)/g)).toHaveLength(1)
  })

  it("ends every email with how to ask: reply, or WhatsApp in the support hours", async () => {
    const { html, text } = await renderEmail(CONTENT, FRAME)

    expect(text).toContain(
      "Questions? Reply to this email or WhatsApp us on +91 98765 43210 https://wa.me/919876543210, 8 am to 8 pm IST, every day."
    )
    expect(html).toContain('href="https://wa.me/919876543210"')
    expect(text).not.toMatch(/trading name/i)
  })

  it("renders hostile values as text, never as markup", async () => {
    const email = await renderEmail(
      {
        subject: HOSTILE,
        preheader: HOSTILE,
        heading: HOSTILE,
        body: <Text>{HOSTILE}</Text>,
      },
      {
        ...FRAME,
        business: { ...FRAME.business, support: { ...FRAME.business.support, hours: HOSTILE } },
      }
    )

    expect(email.html.match(/<img/gi)).toHaveLength(1)
    expect(email.html).not.toMatch(/<script/i)
    expect(email.html).toContain("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;")
    expect(email.text).toContain(HOSTILE)
  })

  it("keeps the subject on one line, so data cannot add a header through it", async () => {
    const email = await renderEmail(
      { ...CONTENT, subject: "Order 1042\r\nBcc: someone@example.com\nconfirmed" },
      FRAME
    )

    expect(email.subject).toBe("Order 1042 Bcc: someone@example.com confirmed")
  })

  it("writes a plain-text part with the heading, the body and the footer, and no preheader", async () => {
    const { text } = await renderEmail(CONTENT, FRAME)

    expect(text).toContain("Thank you, Asha")
    expect(text).toContain("We have your order and will pack it by Monday.")
    expect(text).toContain("8 am to 8 pm IST, every day")
    expect(text).not.toContain("Order 1042: one Kantha stole")
    expect(text).not.toMatch(/<[a-z]/i)
  })
})
