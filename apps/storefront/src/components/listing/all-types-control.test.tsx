// @vitest-environment happy-dom
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { AllTypesControl } from "./all-types-control"

// All types, the Shop by type rail's last tile, in a browser's DOM (DESIGN.md, Shop by type): what
// its press opens, at a phone's width and from 768 px, and each way out. The tiles are the rail's
// to draw, so plain links stand in for them. Where the sheet sits is the browser test's question.

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

let root: Root | undefined

/** The control on a screen of this width, over a sheet of two types. */
async function mount(width: number) {
  window.innerWidth = width
  const container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
  await act(async () =>
    root!.render(
      <AllTypesControl className="tile" label={<span>All types</span>}>
        <ul>
          <li>
            <a href="#basket">Basket</a>
          </li>
          <li>
            <a href="#saree">Saree</a>
          </li>
        </ul>
      </AllTypesControl>
    )
  )
}

beforeEach(() => {
  document.body.replaceChildren()
})
afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
})

const control = () => document.querySelector<HTMLButtonElement>("button.tile")!
const dialog = () => document.querySelector<HTMLElement>("[role=dialog]")
const press = (element: HTMLElement) =>
  act(async () => {
    element.click()
    // The sheet is a module of its own, fetched by the press.
    await import("./type-sheet")
  })
/** The sheet once a press has opened it. */
async function opened() {
  await press(control())
  return dialog()!
}
/** Waits for the sheet to leave and hand the focus back. */
const closed = () =>
  expect.poll(() => [dialog(), document.activeElement]).toEqual([null, control()])

describe("All types", () => {
  it("holds its tiles out of the page until a press opens them in a dialog named Shop by type", async () => {
    await mount(1280)
    expect(control().getAttribute("aria-expanded")).toBe("false")
    expect(document.body.textContent).toBe("All types")

    const sheet = await opened()
    expect(control().getAttribute("aria-expanded")).toBe("true")
    const title = document.getElementById(sheet.getAttribute("aria-labelledby")!)
    expect([title?.tagName, title?.textContent]).toEqual(["H2", "Shop by type"])
    expect([...sheet.querySelectorAll("a")].map((link) => link.textContent)).toEqual([
      "Basket",
      "Saree",
    ])
  })

  it.each([
    { width: 375, slot: "sheet-content", grabber: 1 },
    { width: 767, slot: "sheet-content", grabber: 1 },
    { width: 768, slot: "dialog-content", grabber: 0 },
  ])("opens the $slot at $width px", async ({ width, slot, grabber }) => {
    await mount(width)
    const sheet = await opened()
    expect(sheet.dataset.slot).toBe(slot)
    expect(sheet.querySelectorAll("[data-slot=sheet-grabber]")).toHaveLength(grabber)
  })

  it.each([375, 1280])("closes on Close and gives the focus back at %i px", async (width) => {
    await mount(width)
    const sheet = await opened()
    await press(sheet.querySelector<HTMLButtonElement>('[aria-label="Close"]')!)
    await closed()
  })

  it.each([375, 1280])("closes on Escape and gives the focus back at %i px", async (width) => {
    await mount(width)
    await opened()
    await act(async () => {
      document.activeElement!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })
      )
    })
    await closed()
  })

  it("closes as a type is chosen, so the sheet never outlives the page it opened on", async () => {
    await mount(375)
    const sheet = await opened()
    await press(sheet.querySelector<HTMLAnchorElement>("a")!)
    await expect.poll(dialog).toBeNull()
  })
})
