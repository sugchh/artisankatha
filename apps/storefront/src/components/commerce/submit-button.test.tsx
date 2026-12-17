import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import { formButton, rowButton } from "@/components/ui/button-variants"

import { SubmitButton } from "./submit-button"

// Whether the form is on its way, which only a browser knows: the cases say.
const status = vi.hoisted(() => ({ pending: false }))
vi.mock("react-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-dom")>()),
  useFormStatus: () => ({ pending: status.pending, data: null, method: null, action: null }),
}))

// DESIGN.md, Buttons: a disabled button turns khadi inside a sutli edge with dust words. It is
// never faded, because what a shopper can't press, they still have to read.
describe("the submit button", () => {
  const markup = renderToStaticMarkup(
    <SubmitButton className={rowButton()} disabled>
      Place order
    </SubmitButton>
  )

  it("takes no press while it is disabled", () => {
    expect(markup).toMatch(/^<button type="submit" disabled=""/)
  })

  it("draws a disabled button in the variant's colours, never faded", () => {
    expect(markup).toContain("disabled:bg-khadi")
    expect(markup).not.toMatch(/opacity/)
  })
})

// DESIGN.md, Buttons, Loading: pressed, the label takes its progressive form after the spinner,
// and the button keeps its width (ADR 0136).
describe("the submit button with a progressive form", () => {
  const render = (pending: boolean) => {
    status.pending = pending
    return renderToStaticMarkup(
      <SubmitButton waiting="Saving" className={formButton()}>
        Save changes
      </SubmitButton>
    )
  }
  /** The classes of the cell that holds these words. */
  const cell = (markup: string, words: string) =>
    markup.match(
      new RegExp(`<span class="([^"]*)">(?:<svg.*?</svg>|<span[^>]*></span>)?${words}</span>`)
    )?.[1]

  it("holds both labels in one cell, the progressive one hidden until the press", () => {
    const markup = render(false)

    expect(markup).toMatch(/^<button type="submit" class=/)
    expect(cell(markup, "Save changes")).not.toContain("invisible")
    expect(cell(markup, "Saving")).toContain("invisible")
    expect(markup).not.toContain("<svg")
  })

  it("says Saving after the spinner while the form is on its way, and takes no second press", () => {
    const markup = render(true)

    expect(markup).toMatch(/^<button type="submit" disabled="" aria-busy="true"/)
    expect(cell(markup, "Save changes")).toContain("invisible")
    expect(cell(markup, "Saving")).not.toContain("invisible")
    expect(markup).toContain('data-slot="spinner"')
  })
})

// The checkout's Pay while the store confirms a payment that Razorpay's window handed back: no form
// is on its way, and the label takes its progressive form all the same (ADR 0137).
describe("the submit button while the page waits for something else", () => {
  it("says its progressive form after the spinner, busy, with no press of its form", () => {
    status.pending = false
    const markup = renderToStaticMarkup(
      <SubmitButton waiting="Confirming payment" busy disabled className={rowButton()}>
        Pay ₹1,349
      </SubmitButton>
    )

    expect(markup).toMatch(/^<button type="submit" disabled="" aria-busy="true"/)
    expect(markup).toMatch(/<span class="[^"]*invisible[^"]*">Pay ₹1,349<\/span>/)
    expect(markup).toMatch(/<svg data-slot="spinner".*?<\/svg>Confirming payment<\/span>/)
  })

  // Check payment at the checkout keeps the focus while its form is on its way.
  it("stays focusable while its form is on its way, turned off by aria-disabled", () => {
    status.pending = true
    const markup = renderToStaticMarkup(
      <SubmitButton focusable waiting="Checking payment" className={rowButton()}>
        Check payment
      </SubmitButton>
    )
    status.pending = false

    expect(markup).toMatch(/^<button type="submit" aria-disabled="true" aria-busy="true"/)
    expect(markup).toMatch(/<svg data-slot="spinner".*?<\/svg>Checking payment<\/span>/)
  })

  // Pay's progressive form shows while the store confirms, and not while its own form starts.
  it("lets busy alone decide the progressive form when it is given", () => {
    status.pending = true
    const markup = renderToStaticMarkup(
      <SubmitButton busy={false} waiting="Confirming payment" className={rowButton()}>
        Pay ₹1,349
      </SubmitButton>
    )
    status.pending = false

    expect(markup).toMatch(/^<button type="submit" disabled=""/)
    expect(markup).not.toContain("aria-busy")
    expect(markup).toMatch(/<span class="[^"]*invisible[^"]*">.*Confirming payment<\/span>/)
  })
})
