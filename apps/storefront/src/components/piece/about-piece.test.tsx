// @vitest-environment happy-dom
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, describe, expect, it, vi } from "vitest"

import { AboutPiece } from "./about-piece"

// Drawn in a browser's DOM, as the page is once it hydrates: only React's client checks a list's
// keys, so a server render alone would not show the error.
declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

let root: Root | undefined

const draw = async (props: Parameters<typeof AboutPiece>[0]) => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {})
  root = createRoot(document.body.appendChild(document.createElement("div")))
  await act(async () => root?.render(<AboutPiece {...props} />))
  return error.mock.calls.map((call) => String(call[0]))
}

const texts = (selector: string) =>
  Array.from(document.querySelectorAll(selector), (element) => element.textContent)

afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

describe("AboutPiece", () => {
  // The seed's jewellery sets carry a length for the necklace and one for the earrings.
  it("draws a set's two lengths, each in its own row, with no error from React", async () => {
    const errors = await draw({
      description: null,
      rows: [
        { term: "Length", detail: "necklace 40 cm" },
        { term: "Length", detail: "earrings 4 cm" },
      ],
    })
    expect(errors).toEqual([])
    expect(texts("dl > div")).toEqual(["Lengthnecklace 40 cm", "Lengthearrings 4 cm"])
  })

  it("draws each paragraph of a description that repeats one, with no error from React", async () => {
    const errors = await draw({ description: "Hand-painted.\n\nHand-painted.", rows: [] })
    expect(errors).toEqual([])
    expect(texts("p").slice(0, 2)).toEqual(["Hand-painted.", "Hand-painted."])
  })
})
