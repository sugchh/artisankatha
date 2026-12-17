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
