import { describe, expect, it } from "vitest"

import { optionLine } from "./options"

// The chosen option a line names (04 E.4.6, E.4.8, D.9): the bag and the
// phone buy bar write it from the catalogue, the order view and the invoice
// from the order's variant, so the words live once.

const saree = { variants: [{}, {}] }

describe("optionLine", () => {
  it("names the option with its value", () => {
    expect(optionLine(saree, { options: [{ title: "Blouse piece", value: "Not included" }] })).toBe(
      "Blouse piece: Not included"
    )
  })

  it("parts two options with a comma, in the order they come", () => {
    expect(
      optionLine(saree, {
        options: [
          { title: "Blouse piece", value: "Included" },
          { title: "Colour", value: "Indigo" },
        ],
      })
    ).toBe("Blouse piece: Included, Colour: Indigo")
  })

  it("names nothing for a variant with no options", () => {
    expect(optionLine(saree, { options: [] })).toBeNull()
  })

  it("names nothing for a piece of one variant, which chooses nothing", () => {
    expect(
      optionLine({ variants: [{}] }, { options: [{ title: "Variant", value: "Standard" }] })
    ).toBeNull()
  })
})
