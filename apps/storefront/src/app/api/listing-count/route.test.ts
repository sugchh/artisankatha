import { beforeEach, describe, expect, it, vi } from "vitest"

import type { Listing } from "@/lib/catalogue"
import { readCategory } from "@/lib/data/category"
import { readCatalog } from "@/lib/data/pieces"
import { reportFailure } from "@/lib/report"

import { GET } from "./route"

// The old repo's test of its count route, over the store's two kinds of listing: the whole stall
// and one category (ADR 0065). The old route also words the button, "Show 9 diaries". This one
// answers the number alone, and the sheet words it. The old cases for a craft page and a search
// wait for those pages, with the old addresses (ADR 0011). The case for a category with no page is
// the store's own: such a category gets no count, and costs the catalogue no read.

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
const answer = (total: number): Listing => ({
  cards: [],
  total,
  page: 1,
  page_size: 24,
  page_count: Math.ceil(total / 24),
  facets: { type: [], price: [] },
  batches: [],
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
      type: ["diary"],
      price: [],
    })
    expect(response.status).toBe(200)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect(await response.json()).toEqual({ total: 9 })
  })

  it("counts within the whole stall when the address names no category", async () => {
    read.mockResolvedValue(answer(32))
    const response = await get("price=under-1000&price=under-1000")
    expect(category).not.toHaveBeenCalled()
    expect(read).toHaveBeenCalledExactlyOnceWith({
      batch: null,
      type: [],
      price: ["under-1000"],
    })
    expect(await response.json()).toEqual({ total: 32 })
  })

  it("counts within the listing's arrival batch, the first one the address names", async () => {
    read.mockResolvedValue(answer(12))
    const response = await get("batch=arrived-kantha&batch=arrived-sabai&type=diary")
    expect(read).toHaveBeenCalledExactlyOnceWith({
      batch: "arrived-kantha",
      type: ["diary"],
      price: [],
    })
    expect(await response.json()).toEqual({ total: 12 })
  })

  it.skip("slice 41: keeps a craft page's own scope, its sold pieces counted, whatever craft the form names", async () => {
    read.mockResolvedValue(answer(35))
    const response = await get("scope=craft&handle=kantha&craft=dokra&price=under-1000")
    expect(read).toHaveBeenCalledWith({ craft: ["kantha"], price: ["under-1000"], sold: "last" })
    expect(await response.json()).toEqual({ total: 35 })
  })

  it.skip("slice 42: counts a search's choices within its term, and the batch the form carries", async () => {
    read.mockResolvedValue(answer(0))
    const response = await get("scope=search&q=kantha&batch=arrived-kantha&craft=sabai")
    expect(read).toHaveBeenCalledWith({ q: "kantha", craft: ["sabai"], batch: "arrived-kantha" })
    expect(await response.json()).toEqual({ total: 0 })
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
