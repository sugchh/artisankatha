import { removeAt, replaceAt } from "../lists"

// The seam is the two list changes the Admin forms make in place, a row
// changed and a row removed, each by its place, the list itself untouched.

describe("replaceAt and removeAt", () => {
  const rows = ["hand fan", "tassel", "stand"] as const

  it("changes the row at its place and keeps the others in their order", () => {
    expect(replaceAt(rows, 1, "pouch")).toEqual(["hand fan", "pouch", "stand"])
    expect(rows).toEqual(["hand fan", "tassel", "stand"])
  })

  it("removes the row at its place, and changes nothing for a place past the end", () => {
    expect(removeAt(rows, 0)).toEqual(["tassel", "stand"])
    expect(removeAt(rows, 3)).toEqual([...rows])
  })
})
