import { describe, expect, it } from "vitest"

import { batch, craftValue, listing, typeValue } from "@/lib/catalogue.fixtures"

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
  listingCount,
  listingEndPanel,
  listingNoun,
  listingView,
  scopeQuery,
  toggled,
  withoutBoxes,
  withoutChip,
  type AppliedFilters,
} from "./listing"

// The old store's lib/listing.test.ts, case by case over the store's own functions (ADR 0123 says
// where each one went). pageWindow's cases and the end panel's are the old file's, word for word.
// hasPage is the store's own: the old listing page writes the rule inline. The panel's cases are
// the old file's, and the one for a value the answer doesn't list says the opposite of the old one,
// by the owner's choice (ADR 0062). The chips' cases are the store's own: the old ones read a
// chip's name from the address too (ADR 0063). The filter sheet's cases are the store's own: the
// old sheet sent the panel's form (ADR 0064). What a listing counts is the old file's: "9 diaries"
// under one item type. The count route's address is the store's own: the old one names a scope of
// its own (ADR 0065). The panel's tick is the store's own as well: the old panel submitted the form
// (ADR 0066).

const saree = typeValue("Saree", 17, { plural: "sarees" })
const diary = typeValue("Diary", 9, { plural: "diaries" })
const hat = typeValue("Hat", 0)
const kantha = craftValue("kantha", 18)
const dokra = craftValue("dokra", 6)
const under = { key: "under-1000", label: "Under ₹1,000", count: 9 }
const mid = { key: "1000-2999", label: "₹1,000 to ₹2,999", count: 15 }
const none = { craft: [], type: [], price: [], batch: null }
const stall = { kind: "stall" } as const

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
    const facets = { craft: [], type: [saree], price: [under, mid] }
    const groups = panelFacets(facets, { craft: [], type: [], price: ["under-1000"] })
    expect(groups.map((group) => group.key)).toEqual(["price"])
    expect(groups[0]).toMatchObject({ label: "Price", applied: ["under-1000"] })
    // A facet of one value stays while that value is applied, so the shopper can untick it.
    const ticked = panelFacets(facets, { craft: [], type: ["saree"], price: [] })
    expect(ticked.map((group) => group.key)).toEqual(["type", "price"])
  })

  it("orders the groups item type, craft, price, and keeps only each value's key, label and count", () => {
    const groups = panelFacets(
      { craft: [kantha, dokra], type: [saree, diary], price: [under, mid] },
      none
    )
    expect(groups.map((group) => group.label)).toEqual(["Item type", "Craft", "Price"])
    expect(groups[0]?.values).toEqual([
      { key: "saree", label: "Saree", count: 17, disabled: false },
      { key: "diary", label: "Diary", count: 9, disabled: false },
    ])
  })

  it("draws a value with no pieces disabled, never hidden, unless it is applied", () => {
    const groups = panelFacets(
      {
        craft: [kantha, { ...dokra, count: 0 }],
        type: [diary, hat],
        price: [under, { ...mid, count: 0 }],
      },
      { craft: [], type: [], price: ["1000-2999"] }
    )
    expect(groups.map((group) => group.values.map((value) => [value.key, value.disabled]))).toEqual(
      [
        [
          ["diary", false],
          ["hat", true],
        ],
        [
          ["kantha", false],
          ["dokra", true],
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
      ...saree,
      key: `type-${index}`,
      label: `Type ${index}`,
      count: 9 - index,
    }))
    const [group] = panelFacets({ craft: [], type: types, price: [] }, none)
    expect(group?.values.map((value) => value.key)).toEqual([
      "type-0",
      "type-1",
      "type-2",
      "type-3",
      "type-4",
      "type-5",
    ])
    expect(group?.more.map((value) => value.key)).toEqual(["type-6", "type-7", "type-8"])
    expect(panelFacets({ craft: [], type: [saree, diary], price: [] }, none)[0]?.more).toEqual([])
  })

  it("gives no box to a value the answer doesn't list, so no word on the panel comes from the address (ADR 0062)", () => {
    // A hand-written link can name any value. The answer lists only the values a piece holds.
    const groups = panelFacets(
      { craft: [], type: [saree, diary], price: [under, mid] },
      { craft: [], type: ["basket", "diary"], price: ["call-us-now"] }
    )
    expect(groups[0]?.values.map((value) => value.key)).toEqual(["saree", "diary"])
    expect(groups[0]?.applied).toEqual(["diary"])
    expect(groups[1]?.applied).toEqual([])
    // A facet of one value with only such a value applied is not drawn.
    expect(
      panelFacets(
        { craft: [], type: [saree], price: [] },
        { craft: [], type: ["basket"], price: [] }
      )
    ).toEqual([])
  })
})

describe("appliedFilterCount", () => {
  it("counts the values the panel's boxes apply, which the Filters pill shows", () => {
    const facets = { craft: [], type: [saree, diary], price: [under, mid] }
    expect(appliedFilterCount(panelFacets(facets, none))).toBe(0)
    const groups = panelFacets(facets, {
      craft: [],
      type: ["diary", "saree", "basket"],
      price: ["under-1000"],
    })
    expect(appliedFilterCount(groups)).toBe(3)
  })
})

describe("the chips", () => {
  const facets = { craft: [], type: [saree, diary, hat], price: [under, mid] }

  it("gives each applied value a chip in its box's place, named as the answer names it", () => {
    // The address names diary first. The panel lists saree first, and so do the chips.
    const groups = panelFacets(facets, {
      craft: [],
      type: ["diary", "saree"],
      price: ["1000-2999"],
    })

    expect(filterChips(groups, null)).toEqual([
      { key: "type", value: "saree", label: "Saree" },
      { key: "type", value: "diary", label: "Diary" },
      { key: "price", value: "1000-2999", label: "₹1,000 to ₹2,999" },
    ])
    expect(filterChips(panelFacets(facets, none), null)).toEqual([])
  })

  it("gives no chip to a value the answer doesn't list, and leaves it out of the filters applied (ADR 0063)", () => {
    const groups = panelFacets(facets, {
      craft: [],
      type: ["basket", "diary"],
      price: ["call-us-now"],
    })

    expect(filterChips(groups, null).map((chip) => chip.label)).toEqual(["Diary"])
    expect(appliedFilters(groups, null)).toEqual({
      craft: [],
      type: ["diary"],
      price: [],
      batch: null,
    })
  })

  it("takes a chip's own value out of the filters, and keeps every other", () => {
    const groups = panelFacets(facets, {
      craft: [],
      type: ["saree", "diary"],
      price: ["under-1000"],
    })
    const applied = appliedFilters(groups, null)
    const [first, , band] = filterChips(groups, null)

    expect(withoutChip(applied, first!)).toEqual({
      craft: [],
      type: ["diary"],
      price: ["under-1000"],
      batch: null,
    })
    expect(withoutChip(applied, band!)).toEqual({
      craft: [],
      type: ["saree", "diary"],
      price: [],
      batch: null,
    })
    // The filters a chip was built from stay as they were.
    expect(applied).toEqual({
      craft: [],
      type: ["saree", "diary"],
      price: ["under-1000"],
      batch: null,
    })
  })
})

describe("a craft's filter", () => {
  const facets = { craft: [kantha, dokra], type: [saree, diary], price: [under, mid] }
  const ticked = { craft: ["kantha"], type: ["diary"], price: [], batch: null }

  it("has its chip between the item types' and the price bands', as its group stands", () => {
    const groups = panelFacets(facets, {
      craft: ["dokra", "kantha"],
      type: ["diary"],
      price: ["under-1000"],
    })
    expect(filterChips(groups, null).map((chip) => [chip.key, chip.label])).toEqual([
      ["type", "Diary"],
      ["craft", "Kantha"],
      ["craft", "Dokra"],
      ["price", "Under ₹1,000"],
    ])
    expect(appliedFilterCount(groups)).toBe(4)
  })

  it("is ticked and unticked in the sheet, cleared with the other boxes, and tells two sets apart", () => {
    const groups = panelFacets(facets, none)
    expect(toggled(groups, none, "craft", "kantha").craft).toEqual(["kantha"])
    expect(toggled(groups, ticked, "craft", "kantha").craft).toEqual([])
    expect(withoutBoxes(ticked)).toEqual(none)
    expect(sameFilters(ticked, { ...ticked, craft: ["dokra"] })).toBe(false)
  })

  it("stands first in the address the sheet, a tick and the listing's links write, and is counted with the others", () => {
    expect(filteredAddress("/shop", ticked, "newest")).toBe("/shop?craft=kantha&type=diary")
    const fields = new FormData()
    fields.append("type", "diary")
    fields.append("craft", "kantha")
    expect(panelAddress("/shop", fields, "newest")).toBe("/shop?craft=kantha&type=diary")
    expect(countAddress(stall, ticked)).toBe("/api/listing-count?type=diary&craft=kantha")
  })
})

describe("scopeQuery", () => {
  it("asks the catalogue for the whole stall, one category or one craft", () => {
    expect(scopeQuery(stall)).toEqual({})
    expect(scopeQuery({ kind: "category", handle: "textiles" })).toEqual({ category: "textiles" })
    expect(scopeQuery({ kind: "craft", handle: "kantha" })).toEqual({ in_craft: "kantha" })
  })
})

describe("listingView", () => {
  const arrived = batch({ arrived_on: "2026-12-11" })
  const facets = { craft: [], type: [saree, diary], price: [under, mid] }
  const asked = { craft: [], type: ["diary", "lamp"], price: [], batch: "arrived-kantha" }
  const view = (filters: AppliedFilters = asked, over: Parameters<typeof listing>[1] = {}) =>
    listingView({
      path: "/crafts/kantha#pieces",
      scope: { kind: "craft", handle: "kantha" },
      filters,
      sort: "price_asc",
      catalogue: listing([], { total: 9, facets, batches: [arrived], ...over }),
    })

  it("works out what the address applies, as the answer names it, for the panel, the chips and the links", () => {
    const { groups, batch, applied, chips } = view()
    // The stall has no lamp, so no box, no chip and no link says it.
    expect(groups.map(({ key, applied }) => [key, applied])).toEqual([
      ["type", ["diary"]],
      ["price", []],
    ])
    expect(batch).toBe(arrived)
    expect(applied).toEqual({ craft: [], type: ["diary"], price: [], batch: "arrived-kantha" })
    expect(chips.map(({ label }) => label)).toEqual(["Arrived 11\u00a0Dec", "Diary"])
  })

  it("clears to the listing's own start, in the order it is in", () => {
    expect(view().cleared).toEqual({
      pathname: "/crafts/kantha",
      hash: "pieces",
      search: "?sort=price_asc",
    })
  })

  it("is bare only with no piece and no filter, so a filter that matches nothing can be cleared", () => {
    expect(view(none, { total: 0 }).bare).toBe(true)
    expect(view(asked, { total: 0 }).bare).toBe(false)
    expect(view(none).bare).toBe(false)
  })
})

describe("an arrival batch's chip", () => {
  const facets = { craft: [], type: [saree, diary], price: [under, mid] }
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
    const groups = panelFacets(facets, { craft: [], type: ["diary"], price: [] })
    expect(filterChips(groups, kantha)).toEqual([
      { key: "batch", value: "arrived-kantha", label: "Arrived 11\u00a0Dec" },
      { key: "type", value: "diary", label: "Diary" },
    ])
  })

  it("leaves the filters without the batch, and every box chip keeps it", () => {
    const groups = panelFacets(facets, { craft: [], type: ["diary"], price: [] })
    const applied = appliedFilters(groups, "arrived-kantha")
    const [batch, diary] = filterChips(groups, kantha)
    expect(withoutChip(applied, batch!)).toEqual({
      craft: [],
      type: ["diary"],
      price: [],
      batch: null,
    })
    expect(withoutChip(applied, diary!)).toEqual({
      craft: [],
      type: [],
      price: [],
      batch: "arrived-kantha",
    })
  })

  it("stays in the address a sheet, a tick or a count asks for", () => {
    const batched = { craft: [], type: ["diary"], price: [], batch: "arrived-kantha" }
    expect(filteredAddress("/shop", batched, "newest")).toBe(
      "/shop?type=diary&batch=arrived-kantha"
    )
    expect(withoutBoxes(batched)).toEqual({
      craft: [],
      type: [],
      price: [],
      batch: "arrived-kantha",
    })
    expect(countAddress(stall, batched)).toBe("/api/listing-count?batch=arrived-kantha&type=diary")
    const fields = new FormData()
    fields.append("batch", "arrived-kantha")
    fields.append("type", "diary")
    expect(panelAddress("/shop", fields, "newest")).toBe("/shop?type=diary&batch=arrived-kantha")
    expect(sameFilters(batched, { ...batched, batch: null })).toBe(false)
  })
})

describe("the filter sheet", () => {
  const facets = { craft: [], type: [saree, diary, hat], price: [under, mid] }
  const groups = panelFacets(facets, none)

  it("ticks and unticks a value, and keeps each facet in its boxes' order", () => {
    const diaries = toggled(groups, none, "type", "diary")
    expect(diaries).toEqual({ craft: [], type: ["diary"], price: [], batch: null })
    // Saree is ticked after Diary, and stands before it, as its box does.
    const both = toggled(groups, diaries, "type", "saree")
    expect(both).toEqual({ craft: [], type: ["saree", "diary"], price: [], batch: null })
    expect(toggled(groups, both, "type", "diary")).toEqual({
      craft: [],
      type: ["saree"],
      price: [],
      batch: null,
    })
    // The filters a tick was made from stay as they were.
    expect(diaries).toEqual({ craft: [], type: ["diary"], price: [], batch: null })
    // A value with no box never reaches the filters, so it never reaches the address.
    expect(toggled(groups, diaries, "type", "basket")).toEqual({
      craft: [],
      type: ["diary"],
      price: [],
      batch: null,
    })
  })

  it("tells two sets of filters apart by their values, not their order", () => {
    expect(
      sameFilters(
        { craft: [], type: ["saree", "diary"], price: [], batch: null },
        { craft: [], type: ["diary", "saree"], price: [], batch: null }
      )
    ).toBe(true)
    expect(
      sameFilters(
        { craft: [], type: ["diary"], price: [], batch: null },
        { craft: [], type: ["diary"], price: ["under-1000"], batch: null }
      )
    ).toBe(false)
    expect(
      sameFilters(
        { craft: [], type: ["diary"], price: [], batch: null },
        { craft: [], type: ["saree"], price: [], batch: null }
      )
    ).toBe(false)
    expect(sameFilters(none, none)).toBe(true)
  })

  it("writes one address for one state, as the listing's links write it (ADR 0064)", () => {
    // No newest and no page: the form without scripts would write "?sort=newest&type=diary".
    expect(
      filteredAddress("/shop", { craft: [], type: ["diary"], price: [], batch: null }, "newest")
    ).toBe("/shop?type=diary")
    expect(
      filteredAddress(
        "/shop/art",
        { craft: [], type: ["saree"], price: ["under-1000"], batch: null },
        "price_asc"
      )
    ).toBe("/shop/art?type=saree&price=under-1000&sort=price_asc")
    expect(filteredAddress("/shop", none, "newest")).toBe("/shop")
  })
})

describe("listingNoun", () => {
  const answer = { facets: { craft: [], type: [diary, saree, hat], price: [] } }

  it("names the one item type applied, singular or plural, when its record has a plural", () => {
    expect(listingNoun(answer, { type: ["diary"] }, 9)).toBe("diaries")
    expect(listingNoun(answer, { type: ["diary"] }, 1)).toBe("diary")
  })

  it("counts pieces with no type, several types, a type with no plural or one the answer does not list", () => {
    expect(listingNoun(answer, none, 9)).toBe("pieces")
    expect(listingNoun(answer, { type: ["diary", "saree"] }, 26)).toBe("pieces")
    expect(listingNoun(answer, { type: ["hat"] }, 1)).toBe("piece")
    expect(listingNoun(answer, { type: ["basket"] }, 2)).toBe("pieces")
  })
})

describe("listingCount", () => {
  const facets = { craft: [], type: [diary, saree, hat], price: [] }

  it('names the one item type applied, "9 diaries" or "1 diary"', () => {
    const diaries = { type: ["diary"] }
    expect(listingCount({ total: 9, facets }, diaries)).toBe("9 diaries")
    expect(listingCount({ total: 1, facets }, diaries)).toBe("1 diary")
    // A filter beside it that leaves nothing still counts the type.
    expect(listingCount({ total: 0, facets }, diaries)).toBe("0 diaries")
  })

  it("counts pieces with no type or several applied", () => {
    expect(listingCount({ total: 36, facets }, none)).toBe("36 pieces")
    expect(listingCount({ total: 1, facets }, none)).toBe("1 piece")
    const two = { type: ["diary", "saree"] }
    expect(listingCount({ total: 26, facets }, two)).toBe("26 pieces")
    expect(listingCount({ total: 1, facets }, two)).toBe("1 piece")
  })
})

describe("the filter sheet's count", () => {
  it("says what the filter sheet's button will show, and that nothing matches at zero", () => {
    const facets = { craft: [], type: [diary], price: [] }
    expect(showPiecesLabel({ total: 9, facets }, { type: ["diary"] })).toBe("Show 9 diaries")
    expect(showPiecesLabel({ total: 36, facets }, none)).toBe("Show 36 pieces")
    expect(showPiecesLabel({ total: 1, facets }, none)).toBe("Show 1 piece")
    expect(showPiecesLabel({ total: 0, facets }, none)).toBe("No pieces match")
  })

  it("names the listing and every piece it holds under the sheet's title, and the shop its pieces alone", () => {
    expect(sheetContext("Home and living", 34)).toBe("Home and living, 34 pieces")
    expect(sheetContext("Jewellery", 1)).toBe("Jewellery, 1 piece")
    expect(sheetContext(null, 73)).toBe("73 pieces")
  })

  it("asks the count route within the listing's category or craft, for the ticks alone (ADR 0065)", () => {
    expect(
      countAddress(
        { kind: "category", handle: "home-and-living" },
        {
          craft: [],
          type: ["diary"],
          price: ["under-1000"],
          batch: null,
        }
      )
    ).toBe("/api/listing-count?category=home-and-living&type=diary&price=under-1000")
    expect(countAddress(stall, { craft: [], type: [], price: ["under-1000"], batch: null })).toBe(
      "/api/listing-count?price=under-1000"
    )
    expect(countAddress(stall, none)).toBe("/api/listing-count")
    expect(countAddress({ kind: "craft", handle: "kantha" }, { ...none, type: ["diary"] })).toBe(
      "/api/listing-count?in_craft=kantha&type=diary"
    )
  })
})

describe("a listing that starts further down its page", () => {
  // A craft's pieces start under its story, at #pieces.
  const path = "/crafts/kantha#pieces"

  it("keeps the place at the end of every address, so a shopper never lands at the page's top", () => {
    const fields = new FormData()
    fields.append("type", "diary")
    fields.append("sort", "newest")
    expect(sortedAddress(path, fields, "price_asc")).toBe(
      "/crafts/kantha?type=diary&sort=price_asc#pieces"
    )
    expect(panelAddress(path, fields, "newest")).toBe("/crafts/kantha?type=diary#pieces")
    expect(filteredAddress(path, none, "newest")).toBe("/crafts/kantha#pieces")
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

// The old file's cases of a search, over the store's own functions, then the store's own of a tick.
describe("a search's listing", () => {
  const search = { kind: "search", term: "kantha stole" } as const
  const dokra = { ...none, craft: ["dokra"] }

  it("asks the catalogue for the pieces that hold its term, with every facet still on offer", () => {
    expect(scopeQuery(search)).toEqual({ q: "kantha stole" })
  })

  it("keeps its term in every address: the sheet's, a tick's, the count's and the cleared listing's", () => {
    expect(filteredAddress("/search", dokra, "price_asc", search.term)).toBe(
      "/search?q=kantha%20stole&craft=dokra&sort=price_asc"
    )
    expect(countAddress(search, dokra)).toBe("/api/listing-count?q=kantha+stole&craft=dokra")
    const fields = new FormData()
    fields.append("q", "kantha stole")
    fields.append("craft", "dokra")
    expect(panelAddress("/search", fields, "newest")).toBe("/search?q=kantha%20stole&craft=dokra")
    expect(sortedAddress("/search", fields, "price_asc")).toBe(
      "/search?q=kantha+stole&craft=dokra&sort=price_asc"
    )
    const view = listingView({
      path: "/search",
      scope: search,
      filters: dokra,
      sort: "newest",
      catalogue: listing(),
    })
    expect(view.cleared).toEqual({ pathname: "/search", search: "?q=kantha%20stole" })
  })
})

describe("listingEndPanel", () => {
  const crafts = ["Kantha", "Dokra", "Sabai", "Pattachitra", "Chhau mask making"]

  it("closes the shop with the crafts of the stall and the way to them", () => {
    expect(
      listingEndPanel({ category: null, outside: 0, total: 73, store: 73, crafts, noun: "piece" })
    ).toEqual({
      title: "That's every piece in the stall",
      line: "5 crafts: Kantha, Dokra, Sabai, Pattachitra and Chhau mask making.",
      action: { to: "crafts", label: "See all crafts" },
    })
    expect(
      listingEndPanel({
        category: null,
        outside: 0,
        total: 2,
        store: 2,
        crafts: ["Kantha"],
        noun: "piece",
      }).line
    ).toBe("1 craft: Kantha.")
    expect(
      listingEndPanel({ category: null, outside: 0, total: 2, store: 2, crafts: [], noun: "piece" })
        .line
    ).toBe(null)
  })

  it("closes a category with how many pieces wait in the rest of the stall, and the way to all of them", () => {
    expect(
      listingEndPanel({
        category: "Home and living",
        outside: 0,
        total: 36,
        store: 73,
        crafts,
        noun: "piece",
      })
    ).toEqual({
      title: "That's every piece in Home and living",
      line: "37 more pieces wait in the rest of the stall.",
      action: { to: "shop", label: "See all 73 pieces" },
    })
    expect(
      listingEndPanel({ category: "Art", outside: 0, total: 72, store: 73, crafts, noun: "piece" })
        .line
    ).toBe("1 more piece waits in the rest of the stall.")
    // A category that is the whole stall has nowhere else to send the shopper but the crafts.
    expect(
      listingEndPanel({ category: "Art", outside: 0, total: 73, store: 73, crafts, noun: "piece" })
    ).toEqual({
      title: "That's every piece in Art",
      line: null,
      action: { to: "crafts", label: "See all crafts" },
    })
  })

  it("says how many of the scope's pieces wait outside the filters, and leads to all of them", () => {
    expect(
      listingEndPanel({ category: null, outside: 26, total: 73, store: 73, crafts, noun: "piece" })
    ).toEqual({
      title: "That's every piece that matches",
      line: "26 more pieces wait outside your filters.",
      action: { to: "clear", label: "See all 73 pieces" },
    })
    expect(
      listingEndPanel({
        category: "Home and living",
        outside: 1,
        total: 36,
        store: 73,
        crafts,
        noun: "piece",
      })
    ).toEqual({
      title: "That's every piece that matches",
      line: "1 more piece in Home and living waits outside your filters.",
      action: { to: "clear", label: "See all 36 pieces in Home and living" },
    })
  })

  it("names the item type the listing counts in the title, and keeps its line and action", () => {
    expect(
      listingEndPanel({
        category: "Home and living",
        outside: 27,
        total: 36,
        store: 73,
        crafts,
        noun: "diary",
      })
    ).toEqual({
      title: "That's every diary that matches",
      line: "27 more pieces in Home and living wait outside your filters.",
      action: { to: "clear", label: "See all 36 pieces in Home and living" },
    })
  })
})
