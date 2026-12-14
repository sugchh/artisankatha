import { describe, expect, it } from "vitest"

import {
  FACET_PANEL_MIN_PIECES,
  appliedFilterCount,
  appliedFilters,
  countAddress,
  filterChips,
  filteredAddress,
  hasPage,
  pageWindow,
  panelAddress,
  panelFacets,
  sameFilters,
  sheetContext,
  showPiecesLabel,
  showsFacetPanel,
  sortedAddress,
  listedBatch,
  toggled,
  withoutBoxes,
  withoutChip,
} from "./listing"

// The store's own file until the old lib/listing.test.ts comes whole with slice 42 (ADR 0110): it
// imports the old catalogue answer's fixtures. pageWindow's cases are the old file's, word for
// word. hasPage is the store's own: the old listing page writes the rule inline. The panel's cases
// are the old file's over the store's two facets, and the one for a value the answer doesn't list
// says the opposite of the old one, by the owner's choice (ADR 0062). The chips' cases are the
// store's own: the old ones read a chip's name from the address too (ADR 0063). The filter sheet's
// cases are the store's own: the old sheet sent the panel's form (ADR 0064). The count's cases
// are the store's own too: the old label names one item type, which waits for its plural, and the
// old count route reads a scope the store doesn't have yet (ADR 0065). The panel's tick is the
// store's own as well: the old panel submitted the form (ADR 0066).

const saree = { key: "saree", label: "Saree", count: 17 }
const diary = { key: "diary", label: "Diary", count: 9 }
const hat = { key: "hat", label: "Hat", count: 0 }
const under = { key: "under-1000", label: "Under ₹1,000", count: 9 }
const mid = { key: "1000-2999", label: "₹1,000 to ₹2,999", count: 15 }
const none = { type: [], price: [], batch: null }

describe("pageWindow", () => {
  it("lists every page up to seven", () => {
    expect(pageWindow(1, 1)).toEqual([1])
    expect(pageWindow(3, 7)).toEqual([1, 2, 3, 4, 5, 6, 7])
  })

  it("keeps the first and last pages and the current page's neighbours, with gaps", () => {
    expect(pageWindow(1, 12)).toEqual([1, 2, 3, 4, 5, "gap", 12])
    expect(pageWindow(4, 12)).toEqual([1, 2, 3, 4, 5, "gap", 12])
    expect(pageWindow(5, 12)).toEqual([1, "gap", 4, 5, 6, "gap", 12])
    expect(pageWindow(9, 12)).toEqual([1, "gap", 8, 9, 10, 11, 12])
    expect(pageWindow(12, 12)).toEqual([1, "gap", 8, 9, 10, 11, 12])
  })
})

describe("hasPage", () => {
  it("has every page up to the last", () => {
    expect(hasPage({ page: 1, page_count: 4 })).toBe(true)
    expect(hasPage({ page: 4, page_count: 4 })).toBe(true)
  })

  it("has no page past the last", () => {
    expect(hasPage({ page: 5, page_count: 4 })).toBe(false)
  })

  it("has a first page with no pieces, where the listing shows its empty state", () => {
    expect(hasPage({ page: 1, page_count: 0 })).toBe(true)
    expect(hasPage({ page: 2, page_count: 0 })).toBe(false)
  })
})

describe("sortedAddress", () => {
  it("asks for the listing's path with the sort order chosen, as the form without scripts does", () => {
    const fields = new FormData()
    fields.append("sort", "newest")

    expect(sortedAddress("/shop", fields, "price_asc")).toBe("/shop?sort=price_asc")
    expect(sortedAddress("/shop/textiles", fields, "newest")).toBe("/shop/textiles?sort=newest")
  })

  it("keeps the form's other fields, in their order, and sends one sort order", () => {
    // The filters' fields come with slice 4. A field the form repeats is sent each time.
    const fields = new FormData()
    fields.append("craft", "kantha")
    fields.append("sort", "price_asc")
    fields.append("craft", "dokra")
    fields.append("q", "red sari")

    expect(sortedAddress("/shop", fields, "price_desc")).toBe(
      "/shop?craft=kantha&craft=dokra&q=red+sari&sort=price_desc"
    )
  })
})

describe("showsFacetPanel", () => {
  it("shows the panel from twelve pieces, and keeps it while a filter is applied", () => {
    expect(showsFacetPanel(0, FACET_PANEL_MIN_PIECES - 1)).toBe(false)
    expect(showsFacetPanel(0, FACET_PANEL_MIN_PIECES)).toBe(true)
    expect(showsFacetPanel(1, 3)).toBe(true)
  })
})

describe("panelFacets", () => {
  it("renders only a facet with two or more values, in the panel's order, with what is applied", () => {
    const facets = { type: [saree], price: [under, mid] }
    const groups = panelFacets(facets, { type: [], price: ["under-1000"] })
    expect(groups.map((group) => group.key)).toEqual(["price"])
    expect(groups[0]).toMatchObject({ label: "Price", applied: ["under-1000"] })
    // A facet of one value stays while that value is applied, so the shopper can untick it.
    const ticked = panelFacets(facets, { type: ["saree"], price: [] })
    expect(ticked.map((group) => group.key)).toEqual(["type", "price"])
  })

  it("orders the groups item type, price, and keeps only each value's key, label and count", () => {
    const groups = panelFacets({ type: [saree, diary], price: [under, mid] }, none)
    expect(groups.map((group) => group.label)).toEqual(["Item type", "Price"])
    expect(groups[0]?.values).toEqual([
      { key: "saree", label: "Saree", count: 17, disabled: false },
      { key: "diary", label: "Diary", count: 9, disabled: false },
    ])
  })

  it("draws a value with no pieces disabled, never hidden, unless it is applied", () => {
    const groups = panelFacets(
      { type: [diary, hat], price: [under, { ...mid, count: 0 }] },
      { type: [], price: ["1000-2999"] }
    )
    expect(groups.map((group) => group.values.map((value) => [value.key, value.disabled]))).toEqual(
      [
        [
          ["diary", false],
          ["hat", true],
        ],
        [
          ["under-1000", false],
          ["1000-2999", false],
        ],
      ]
    )
  })

  it('shows six values of a group and keeps the rest for "Show N more"', () => {
    const types = Array.from({ length: 9 }, (_, index) => ({
      key: `type-${index}`,
      label: `Type ${index}`,
      count: 9 - index,
    }))
    const [group] = panelFacets({ type: types, price: [] }, none)
    expect(group?.values.map((value) => value.key)).toEqual([
      "type-0",
      "type-1",
      "type-2",
      "type-3",
      "type-4",
      "type-5",
    ])
    expect(group?.more.map((value) => value.key)).toEqual(["type-6", "type-7", "type-8"])
    expect(panelFacets({ type: [saree, diary], price: [] }, none)[0]?.more).toEqual([])
  })

  it("gives no box to a value the answer doesn't list, so no word on the panel comes from the address (ADR 0062)", () => {
    // A hand-written link can name any value. The answer lists only the values a piece holds.
    const groups = panelFacets(
      { type: [saree, diary], price: [under, mid] },
      { type: ["basket", "diary"], price: ["call-us-now"] }
    )
    expect(groups[0]?.values.map((value) => value.key)).toEqual(["saree", "diary"])
    expect(groups[0]?.applied).toEqual(["diary"])
    expect(groups[1]?.applied).toEqual([])
    // A facet of one value with only such a value applied is not drawn.
    expect(panelFacets({ type: [saree], price: [] }, { type: ["basket"], price: [] })).toEqual([])
  })
})

describe("appliedFilterCount", () => {
  it("counts the values the panel's boxes apply, which the Filters pill shows", () => {
    const facets = { type: [saree, diary], price: [under, mid] }
    expect(appliedFilterCount(panelFacets(facets, none))).toBe(0)
    const groups = panelFacets(facets, {
      type: ["diary", "saree", "basket"],
      price: ["under-1000"],
    })
    expect(appliedFilterCount(groups)).toBe(3)
  })
})

describe("the chips", () => {
  const facets = { type: [saree, diary, hat], price: [under, mid] }

  it("gives each applied value a chip in its box's place, named as the answer names it", () => {
    // The address names diary first. The panel lists saree first, and so do the chips.
    const groups = panelFacets(facets, { type: ["diary", "saree"], price: ["1000-2999"] })

    expect(filterChips(groups, null)).toEqual([
      { key: "type", value: "saree", label: "Saree" },
      { key: "type", value: "diary", label: "Diary" },
      { key: "price", value: "1000-2999", label: "₹1,000 to ₹2,999" },
    ])
    expect(filterChips(panelFacets(facets, none), null)).toEqual([])
  })

  it("gives no chip to a value the answer doesn't list, and leaves it out of the filters applied (ADR 0063)", () => {
    const groups = panelFacets(facets, { type: ["basket", "diary"], price: ["call-us-now"] })

    expect(filterChips(groups, null).map((chip) => chip.label)).toEqual(["Diary"])
    expect(appliedFilters(groups, null)).toEqual({ type: ["diary"], price: [], batch: null })
  })

  it("takes a chip's own value out of the filters, and keeps every other", () => {
    const groups = panelFacets(facets, { type: ["saree", "diary"], price: ["under-1000"] })
    const applied = appliedFilters(groups, null)
    const [first, , band] = filterChips(groups, null)

    expect(withoutChip(applied, first!)).toEqual({
      type: ["diary"],
      price: ["under-1000"],
      batch: null,
    })
    expect(withoutChip(applied, band!)).toEqual({
      type: ["saree", "diary"],
      price: [],
      batch: null,
    })
    // The filters a chip was built from stay as they were.
    expect(applied).toEqual({ type: ["saree", "diary"], price: ["under-1000"], batch: null })
  })
})

describe("an arrival batch's chip", () => {
  const facets = { type: [saree, diary], price: [under, mid] }
  const kantha = {
    handle: "arrived-kantha",
    title: "Kantha",
    arrived_on: "2026-12-11",
    note: null,
    count: 35,
  }

  it("finds the batch the address asks for among the stall's, and none it doesn't have", () => {
    expect(listedBatch([kantha], "arrived-kantha")).toBe(kantha)
    expect(listedBatch([kantha], "arrived-dokra")).toBeNull()
    expect(listedBatch([kantha], null)).toBeNull()
  })

  it("leads the chips, named by its day as its pieces' badge names it", () => {
    const groups = panelFacets(facets, { type: ["diary"], price: [] })
    expect(filterChips(groups, kantha)).toEqual([
      { key: "batch", value: "arrived-kantha", label: "Arrived 11\u00a0Dec" },
      { key: "type", value: "diary", label: "Diary" },
    ])
  })

  it("leaves the filters without the batch, and every box chip keeps it", () => {
    const groups = panelFacets(facets, { type: ["diary"], price: [] })
    const applied = appliedFilters(groups, "arrived-kantha")
    const [batch, diary] = filterChips(groups, kantha)
    expect(withoutChip(applied, batch!)).toEqual({ type: ["diary"], price: [], batch: null })
    expect(withoutChip(applied, diary!)).toEqual({ type: [], price: [], batch: "arrived-kantha" })
  })

  it("stays in the address a sheet, a tick or a count asks for", () => {
    const batched = { type: ["diary"], price: [], batch: "arrived-kantha" }
    expect(filteredAddress("/shop", batched, "newest")).toBe(
      "/shop?type=diary&batch=arrived-kantha"
    )
    expect(withoutBoxes(batched)).toEqual({ type: [], price: [], batch: "arrived-kantha" })
    expect(countAddress(null, batched)).toBe("/api/listing-count?batch=arrived-kantha&type=diary")
    const fields = new FormData()
    fields.append("batch", "arrived-kantha")
    fields.append("type", "diary")
    expect(panelAddress("/shop", fields, "newest")).toBe("/shop?type=diary&batch=arrived-kantha")
    expect(sameFilters(batched, { ...batched, batch: null })).toBe(false)
  })
})

describe("the filter sheet", () => {
  const facets = { type: [saree, diary, hat], price: [under, mid] }
  const groups = panelFacets(facets, none)

  it("ticks and unticks a value, and keeps each facet in its boxes' order", () => {
    const diaries = toggled(groups, none, "type", "diary")
    expect(diaries).toEqual({ type: ["diary"], price: [], batch: null })
    // Saree is ticked after Diary, and stands before it, as its box does.
    const both = toggled(groups, diaries, "type", "saree")
    expect(both).toEqual({ type: ["saree", "diary"], price: [], batch: null })
    expect(toggled(groups, both, "type", "diary")).toEqual({
      type: ["saree"],
      price: [],
      batch: null,
    })
    // The filters a tick was made from stay as they were.
    expect(diaries).toEqual({ type: ["diary"], price: [], batch: null })
    // A value with no box never reaches the filters, so it never reaches the address.
    expect(toggled(groups, diaries, "type", "basket")).toEqual({
      type: ["diary"],
      price: [],
      batch: null,
    })
  })

  it("tells two sets of filters apart by their values, not their order", () => {
    expect(
      sameFilters(
        { type: ["saree", "diary"], price: [], batch: null },
        { type: ["diary", "saree"], price: [], batch: null }
      )
    ).toBe(true)
    expect(
      sameFilters(
        { type: ["diary"], price: [], batch: null },
        { type: ["diary"], price: ["under-1000"], batch: null }
      )
    ).toBe(false)
    expect(
      sameFilters(
        { type: ["diary"], price: [], batch: null },
        { type: ["saree"], price: [], batch: null }
      )
    ).toBe(false)
    expect(sameFilters(none, none)).toBe(true)
  })

  it("writes one address for one state, as the listing's links write it (ADR 0064)", () => {
    // No newest and no page: the form without scripts would write "?sort=newest&type=diary".
    expect(filteredAddress("/shop", { type: ["diary"], price: [], batch: null }, "newest")).toBe(
      "/shop?type=diary"
    )
    expect(
      filteredAddress(
        "/shop/art",
        { type: ["saree"], price: ["under-1000"], batch: null },
        "price_asc"
      )
    ).toBe("/shop/art?type=saree&price=under-1000&sort=price_asc")
    expect(filteredAddress("/shop", none, "newest")).toBe("/shop")
  })
})

describe("the filter sheet's count", () => {
  it("names what Show pieces would show, and says when nothing matches", () => {
    expect(showPiecesLabel(9)).toBe("Show 9 pieces")
    expect(showPiecesLabel(1)).toBe("Show 1 piece")
    expect(showPiecesLabel(0)).toBe("No pieces match")
    // A count the store couldn't read leaves a button that still applies the ticks.
    expect(showPiecesLabel(null)).toBe("Show pieces")
  })

  it("names the listing and every piece it holds under the sheet's title, and the shop its pieces alone", () => {
    expect(sheetContext("Home and living", 34)).toBe("Home and living, 34 pieces")
    expect(sheetContext("Jewellery", 1)).toBe("Jewellery, 1 piece")
    expect(sheetContext(null, 73)).toBe("73 pieces")
  })

  it("asks the count route within the listing's category, for the ticks alone (ADR 0065)", () => {
    expect(
      countAddress("home-and-living", { type: ["diary"], price: ["under-1000"], batch: null })
    ).toBe("/api/listing-count?category=home-and-living&type=diary&price=under-1000")
    expect(countAddress(null, { type: [], price: ["under-1000"], batch: null })).toBe(
      "/api/listing-count?price=under-1000"
    )
    expect(countAddress(null, none)).toBe("/api/listing-count")
  })
})

describe("a tick in the panel", () => {
  /** The listing form's fields, in the order the browser reads them from its boxes and radios. */
  const form = (...pairs: [string, string][]) => {
    const fields = new FormData()
    for (const [name, value] of pairs) fields.append(name, value)
    return fields
  }

  it("asks for the address the listing's links write, from the form's ticked boxes (ADR 0066)", () => {
    // The form without scripts would write "?sort=newest&type=diary".
    expect(panelAddress("/shop", form(["sort", "newest"], ["type", "diary"]), "newest")).toBe(
      "/shop?type=diary"
    )
    expect(
      panelAddress("/shop/art", form(["type", "saree"], ["price", "under-1000"]), "price_asc")
    ).toBe("/shop/art?type=saree&price=under-1000&sort=price_asc")
  })

  it("keeps the boxes' order, and leaves every other field of the form out", () => {
    const fields = form(["sort", "price_desc"], ["type", "saree"], ["type", "diary"], ["page", "3"])
    // The server hands over the sort order, and a new filter starts on the first page.
    expect(panelAddress("/shop", fields, "price_asc")).toBe(
      "/shop?type=saree&type=diary&sort=price_asc"
    )
  })

  it("asks for the bare listing once the last box is unticked", () => {
    expect(panelAddress("/shop", form(["sort", "newest"]), "newest")).toBe("/shop")
  })
})
