import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { rowButton } from "@/components/ui/button-variants"

import { SubmitButton } from "./submit-button"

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
