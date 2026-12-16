import { render, toPlainText } from "react-email"
import type { ReactNode } from "react"

import { EmailLayout, type EmailFrame } from "./layout"

/** What a template makes of its data: everything but the shared frame. */
export type EmailContent = Readonly<{
  subject: string
  /** The inbox's preview line: hidden in the HTML, and left out of the text part. */
  preheader: string
  heading: string
  body: ReactNode
}>

export type RenderedEmail = Readonly<{ subject: string; html: string; text: string }>

// The text part comes from the same HTML, so the two never drift apart. Headings keep their case,
// where html-to-text would write them in capitals.
const TEXT_OPTIONS = {
  selectors: ["h1", "h2"].map((selector) => ({ selector, options: { uppercase: false } })),
}

/** Renders a template's content inside the frame: the subject, the HTML and its text part. */
export async function renderEmail(
  content: EmailContent,
  frame: EmailFrame
): Promise<RenderedEmail> {
  const html = await render(
    <EmailLayout preheader={content.preheader} heading={content.heading} frame={frame}>
      {content.body}
    </EmailLayout>
  )
  return {
    // A subject is one header line: a line break in the data never starts another.
    subject: content.subject.replace(/\s*[\r\n]+\s*/g, " "),
    html,
    text: toPlainText(html, TEXT_OPTIONS),
  }
}
