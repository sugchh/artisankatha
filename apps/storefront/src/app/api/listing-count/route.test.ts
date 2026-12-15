import { beforeEach, describe, expect, it, vi } from "vitest"

import { listing, typeValue } from "@/lib/catalogue.fixtures"
import { readCategory } from "@/lib/data/category"
import { readCatalog } from "@/lib/data/pieces"
import { reportFailure } from "@/lib/report"

import { GET } from "./route"

// The old repo's test of its count route, over the store's three kinds of listing: the whole stall,
// one category and one craft (ADR 0065). A craft's page lists no sold piece, so its count leaves
// them out. The old case for a search waits for its page, with the old address (ADR 0011). The case
// for a category with no page is the store's own: such a category gets no count, and costs the
// catalogue no read.

vi.mock("@/lib/data/pieces", () => ({ readCatalog: vi.fn() }))
vi.mock("@/lib/data/category", () => ({ readCategory: vi.fn() }))
vi.mock("@/lib/report", () => ({ reportFailure: vi.fn() }))

const read = vi.mocked(readCatalog)
const category = vi.mocked(readCategory)
const report = vi.mocked(reportFailure)

const HOME = { name: "Home and living", handle: "home-and-living", description: null }

const get = (search: string) =>
  GET(new Request(`http://localhost:3000/api/listing-count?${search}`))

/** A listing as readCatalog answers it, with `total` pieces that match. */
const answer = (total: number) =>
  listing([], {
    total,
    facets: { craft: [], type: [typeValue("Diary", total, { plural: "diaries" })], price: [] },
  })

beforeEach(() => {
  vi.clearAllMocks()
  // Medusa lists Home and living, and no other category.
  category.mockImplementation(async (handle) => (handle === HOME.handle ? HOME : null))
})

describe("GET /api/listing-count", () => {
  it("counts what a category's ticks would show, and is never stored", async () => {
    read.mockResolvedValue(answer(9))
    const response = await get("category=home-and-living&type=diary&sort=price_asc")
    expect(read).toHaveBeenCalledExactlyOnceWith({
      category: "home-and-living",
      batch: null,
      craft: [],
      type: ["diary"],
      price: [],
    })
    expect(response.status).toBe(200)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect(await response.json()).toEqual({ total: 9, label: "Show 9 diaries" })
  })

  it("counts within the whole stall when the address names no category", async () => {
    read.mockResolvedValue(answer(32))
    const response = await get("price=under-1000&price=under-1000")
    expect(category).not.toHaveBeenCalled()
    expect(read).toHaveBeenCalledExactlyOnceWith({
      batch: null,
      craft: [],
      type: [],
      price: ["under-1000"],
    })
    expect(await response.json()).toEqual({ total: 32, label: "Show 32 pieces" })
  })

  it("counts within the listing's arrival batch, the first one the address names", async () => {
    read.mockResolvedValue(answer(12))
    const response = await get("batch=arrived-kantha&batch=arrived-sabai&type=diary")
    expect(read).toHaveBeenCalledExactlyOnceWith({
      batch: "arrived-kantha",
      craft: [],
      type: ["diary"],
      price: [],
    })
    expect(await response.json()).toEqual({ total: 12, label: "Show 12 diaries" })
  })

  it("counts the crafts ticked with the rest", async () => {
    read.mockResolvedValue(answer(12))
    await get("type=diary&craft=kantha&craft=kantha&craft=dokra")
    expect(read).toHaveBeenCalledExactlyOnceWith({
      batch: null,
      craft: ["kantha", "dokra"],
      type: ["diary"],
      price: [],
    })
  })

  it("keeps a craft page's own scope, whatever craft the form names", async () => {
    read.mockResolvedValue(answer(35))
    const response = await get("in_craft=kantha&craft=dokra&price=under-1000")
    expect(read).toHaveBeenCalledExactlyOnceWith({
      in_craft: "kantha",
      batch: null,
      craft: [],
      type: [],
      price: ["under-1000"],
    })
    expect(await response.json()).toEqual({ total: 35, label: "Show 35 pieces" })
  })

  it("answers 404 for a craft the store doesn't have, and reads no piece", async () => {
    for (const search of ["in_craft=batik", "in_craft=", "in_craft=Kantha"]) {
      expect((await get(search)).status, search).toBe(404)
    }
    expect(read).not.toHaveBeenCalled()
  })

  it("counts a search's choices within its term, and the batch the form carries", async () => {
    read.mockResolvedValue(answer(0))
    const response = await get("q=kantha&batch=arrived-kantha&craft=sabai")
    expect(read).toHaveBeenCalledWith({
      q: "kantha",
      craft: ["sabai"],
      type: [],
      price: [],
      batch: "arrived-kantha",
    })
    expect(await response.json()).toEqual({ total: 0, label: "No pieces match" })
  })

  it("reads a search's term as its page does, and answers 404 for none", async () => {
    read.mockResolvedValue(answer(3))
    await get("q=%20kantha%20")
    expect(read).toHaveBeenCalledWith(expect.objectContaining({ q: "kantha" }))
    read.mockClear()
    expect((await get("q=%20")).status).toBe(404)
    expect(read).not.toHaveBeenCalled()
  })

  it("says that nothing matches", async () => {
    read.mockResolvedValue(answer(0))
    const response = await get("type=diary&price=10000-and-over")
    expect(await response.json()).toEqual({ total: 0, label: "No pieces match" })
  })

  it("answers 404 for a category with no page, and reads no piece", async () => {
    // A category kept Private in Admin, one nobody made, and words that are no handle.
    for (const search of ["category=gift-stock", "category=", "category=Home%20and%20living"]) {
      expect((await get(search)).status, search).toBe(404)
    }
    expect(read).not.toHaveBeenCalled()
  })

  it("answers 503 when the stall can't be read, logged under a fixed label", async () => {
    const failure = new Error("backend down")
    read.mockRejectedValue(failure)
    const response = await get("type=diary")
    expect(response.status).toBe(503)
    expect(report).toHaveBeenCalledExactlyOnceWith("listing_count_failed", failure)
  })
})
