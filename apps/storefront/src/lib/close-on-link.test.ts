// @vitest-environment happy-dom
import type { MouseEvent } from "react"
import { describe, expect, it, vi } from "vitest"

import { closeOnLink } from "./close-on-link"

// A press in an overlay that holds links: on a link, or on anything inside one, it closes the
// overlay; anywhere else it doesn't. In the browser the shell, rail and bag journeys follow a link
// out of each.

/** Presses the first element a selector finds in an overlay, and says what the overlay was told. */
function press(selector: string) {
  document.body.innerHTML = `<div><p>Words</p><a href="/shop"><span>Shop</span></a></div>`
  const onOpenChange = vi.fn()
  const target = document.querySelector(selector)
  closeOnLink(onOpenChange)({ target } as unknown as MouseEvent<HTMLElement>)
  return onOpenChange.mock.calls
}

describe("closeOnLink", () => {
  it("closes the overlay on a link, and on what a link holds", () => {
    expect(press("a")).toEqual([[false]])
    expect(press("a span")).toEqual([[false]])
  })

  it("leaves it open on anything else", () => {
    expect(press("p")).toEqual([])
    expect(press("div")).toEqual([])
  })
})
