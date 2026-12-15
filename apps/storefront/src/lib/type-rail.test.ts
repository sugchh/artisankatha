import { describe, expect, it } from "vitest"

import { markedType, railTiles } from "./type-rail"

// What the Shop by type rail shows in a row that holds so many tiles (DESIGN.md, Shop by type;
// Issue 262). The server writes each tile once, with the fewest tiles its row must hold for it to
// show, and the row's container queries do the rest. So the rule is tested here as a row reads it:
// for every count of types from 1 to 20, every place of the marked type, and every row.

/** So many item types, named in the answer's order: "1", "2" and on. */
const types = (count: number) =>
  Array.from({ length: count }, (_, index) => ({ key: String(index + 1) }))

/**
 * What a row that holds `holds` tiles shows, left to right, All types as "All": the rail draws it
 * until the row holds every type (components/listing/type-rail.test.tsx).
 */
function shown(count: number, marked: string | null, holds: number): string[] {
  return [
    ...railTiles(types(count), marked)
      .filter(({ from }) => from <= holds)
      .map(({ type }) => type.key),
    ...(holds < count ? ["All"] : []),
  ]
}

/** The widest row holds 13 tiles: twelve types and All types. */
const ROWS = Array.from({ length: 13 }, (_, index) => index + 1)

describe("the Shop by type rail's tiles", () => {
  it("shows as many types as fit, in the answer's order, then All types: 2 in a row of three, 3 in a row of four", () => {
    expect(shown(14, null, 3)).toEqual(["1", "2", "All"])
    expect(shown(14, null, 4)).toEqual(["1", "2", "3", "All"])
    expect(shown(14, null, 7)).toEqual(["1", "2", "3", "4", "5", "6", "All"])
  })

  it("stops at twelve types, so a fourteenth waits behind All types in the widest row", () => {
    expect(shown(14, null, 13)).toEqual([...types(12).map(({ key }) => key), "All"])
    // The server writes no tile that no row shows.
    expect(railTiles(types(20), null)).toHaveLength(12)
  })

  it("shows the one type that would be left over in place of All types", () => {
    // Four types in a row of four: three and All types would leave one out.
    expect(shown(4, null, 3)).toEqual(["1", "2", "All"])
    expect(shown(4, null, 4)).toEqual(["1", "2", "3", "4"])
    expect(shown(13, null, 12)).toEqual([...types(11).map(({ key }) => key), "All"])
    expect(shown(13, null, 13)).toEqual(types(13).map(({ key }) => key))
  })

  it("has no All types once every type shows, and none at all for a stall of one type", () => {
    expect(shown(4, null, 9)).toEqual(["1", "2", "3", "4"])
    for (const holds of ROWS) expect(shown(1, null, holds)).toEqual(["1"])
  })

  it("gives a marked type that the row has no place for the last place before All types", () => {
    expect(shown(14, "10", 3)).toEqual(["1", "10", "All"])
    expect(shown(14, "10", 5)).toEqual(["1", "2", "3", "10", "All"])
    // In a row of eleven its own place comes, and the types before it are all there.
    expect(shown(14, "10", 11)).toEqual([...types(10).map(({ key }) => key), "All"])
    // Past the twelfth it keeps the last place in every row.
    expect(shown(14, "14", 13)).toEqual([...types(11).map(({ key }) => key), "14", "All"])
  })

  it("keeps the row's order when the marked type has a place of its own", () => {
    expect(shown(14, "1", 4)).toEqual(["1", "2", "3", "All"])
    expect(shown(14, "3", 4)).toEqual(["1", "2", "3", "All"])
  })

  it("marks nothing for a type the stall has none of", () => {
    expect(railTiles(types(5), "lamp")).toEqual(railTiles(types(5), null))
  })

  it("has no tile while the stall has no type", () => {
    expect(railTiles([], null)).toEqual([])
  })

  // Every count and every place of the mark, against the rule as Issue 262 says it.
  it.each(Array.from({ length: 20 }, (_, index) => index + 1))(
    "keeps the rule for %i types, whichever is marked",
    (count) => {
      const keys = types(count).map(({ key }) => key)
      for (const marked of [null, ...keys]) {
        for (const holds of ROWS) {
          const row = shown(count, marked, holds)
          const message = `${count} types, ${marked ?? "none"} marked, a row of ${holds}`
          // The row is never longer than it holds, and is full while a type is left out of it.
          expect(row.length, message).toBe(Math.min(count, holds))
          // All types stands last, exactly while a type is left out, and never for one alone.
          const left = keys.filter((key) => !row.includes(key))
          expect(row.includes("All"), message).toBe(left.length > 0)
          expect(left, message).not.toHaveLength(1)
          if (left.length > 0) expect(row.at(-1), message).toBe("All")
          const tiles = row.filter((key) => key !== "All")
          // The shown types keep the answer's order, the marked one among them.
          expect(tiles, message).toEqual(keys.filter((key) => tiles.includes(key)))
          if (marked !== null && tiles.length > 0) expect(tiles, message).toContain(marked)
          // Past the marked type, the row holds the first types of the answer and no others.
          const others = tiles.filter((key) => key !== marked)
          const first = keys.filter((key) => key !== marked).slice(0, others.length)
          expect(others, message).toEqual(first)
        }
      }
    }
  )

  it("says which tiles every ordinary row shows: the first two, or the first and the marked one", () => {
    const always = (marked: string | null) =>
      railTiles(types(14), marked)
        .filter(({ from }) => from <= 3)
        .map(({ type }) => type.key)
    expect(always(null)).toEqual(["1", "2"])
    expect(always("2")).toEqual(["1", "2"])
    expect(always("10")).toEqual(["1", "10"])
  })
})

describe("the type a shop's address marks", () => {
  const none = { type: [], price: [], craft: [], batch: null }

  it("is the one item type, when nothing else narrows the shop", () => {
    expect(markedType({ ...none, type: ["saree"] })).toBe("saree")
  })

  it("is none with no type, with two, or beside any other filter", () => {
    expect(markedType(none)).toBeNull()
    expect(markedType({ ...none, type: ["saree", "diary"] })).toBeNull()
    expect(markedType({ ...none, type: ["saree"], price: ["under-1000"] })).toBeNull()
    expect(markedType({ ...none, type: ["saree"], craft: ["kantha"] })).toBeNull()
    expect(markedType({ ...none, type: ["saree"], batch: "arrived-kantha" })).toBeNull()
  })
})
