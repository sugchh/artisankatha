import { beforeEach, describe, expect, it, vi } from "vitest"

import { batch, card, catalogue, craftValue, photo } from "@/lib/catalogue.fixtures"
import { catalogPage } from "@/lib/data/pieces"

import { readHome } from "./home"

// The home's read, over the catalogue's answers: which pages of the stall it asks for, and what it
// hands each section. The sections' own rules are lib/home.test.ts's question.

vi.mock("next/server", () => ({ connection: async () => {} }))
vi.mock("next/cache", () => ({ cacheLife: () => {} }))
vi.mock("@/lib/data/pieces", () => ({ catalogPage: vi.fn(), storeToday: () => "2026-12-15" }))

const read = vi.mocked(catalogPage)

const piece = (handle: string) => card({ handle, image: photo(handle) })
const kantha = batch({ count: 2 })
const ofBatch = [piece("stole"), piece("saree")]
const stall = catalogue({
  cards: [...ofBatch, piece("owl"), piece("tray")],
  batches: [kantha],
  facets: {
    craft: [
      craftValue("kantha", 3, { images: ["stole", "saree", "old-diary"].map(photo) }),
      craftValue("dokra", 1, { images: [photo("owl")] }),
    ],
    type: [],
    price: [],
  },
})
const batchPage = catalogue({
  cards: ofBatch,
  total: 2,
  batches: [kantha],
  facets: { craft: [craftValue("kantha", 2)], type: [], price: [] },
})

beforeEach(() => {
  read.mockReset()
  read.mockImplementation(async (query) => (query.batch === undefined ? stall : batchPage))
})

describe("readHome", () => {
  it("reads the stall's first page and its newest batch's, two entries the shop shares, and nothing else", async () => {
    await readHome()
    expect(read.mock.calls).toEqual([[{}], [{ batch: "arrived-kantha" }]])
  })

  it("hands the plate its batch and its craft, and Just in and each craft's tile what the plate doesn't show", async () => {
    const { plate, justIn, crafts, craftPhotos } = await readHome()

    // Two photographs, so the plate shows the first alone.
    expect(plate).toMatchObject({
      kind: "batch",
      lead: "2 pieces, from a craft of Birbhum, West Bengal.",
      photos: [photo("stole")],
      craft: { handle: "kantha", name: "Kantha", count: 3 },
    })
    expect(justIn.map(({ handle }) => handle)).toEqual(["saree", "owl", "tray", "stole"])
    expect(crafts.map(({ craft }) => craft.handle)).toEqual(["kantha", "dokra"])
    // Kantha's tile passes over the stole and the saree. The stall has no other Dokra to show.
    expect(craftPhotos).toEqual(
      new Map([
        ["kantha", photo("old-diary")],
        ["dokra", photo("owl")],
      ])
    )
  })

  it("reads no batch while the stall has none, and keeps the store's words", async () => {
    read.mockResolvedValue(catalogue({ cards: [piece("owl")] }))
    expect((await readHome()).plate).toEqual({ kind: "store" })
    expect(read).toHaveBeenCalledOnce()
  })
})
