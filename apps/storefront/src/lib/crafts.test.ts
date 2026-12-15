import {
  CRAFTS,
  craftByHandle,
  type CatalogPhotoFacetValueDTO,
  type Craft,
} from "@artisankatha/shared"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { craftValue, photo, typeValue } from "@/lib/catalogue.fixtures"
import { readCraftContent } from "@/lib/content"

import {
  craftCount,
  craftEndPanel,
  craftFigures,
  craftPieces,
  craftPlace,
  liveCraftCount,
  readCraftPage,
  readCraftsWithPages,
  readLiveCraftRows,
} from "./crafts"

// The crafts' own rules, over the registry, the content files and the catalogue's craft facet, so
// the crafts index, a craft's page, the menu and the home read, then call these, and each rule is
// tested without a backend. The old repo's test, with the store's own cases for the rows its lists
// draw. A craft names one place, its district and state, on every surface, as the approved design
// draws it, so the old short form with the states alone is gone. A craft's page lists only pieces
// for sale, so its figures count no sold piece and name no newest batch, and the crafts index has no
// figures of its own (the owner's decisions of 14 and 15 December 2026).

vi.mock("@/lib/content", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/content")>()),
  readCraftContent: vi.fn(),
}))

const content = vi.mocked(readCraftContent)

/** Every craft has a file, whose summary is its handle, but for those named. */
const filesWithout = (...missing: string[]) =>
  content.mockImplementation(async (handle) =>
    missing.includes(handle)
      ? null
      : {
          hero: null,
          summary: `About ${handle}.`,
          sources: [{ title: "A book" }],
          last_updated: "2026-10-21",
          body: "",
        }
  )

const stall = (...craft: CatalogPhotoFacetValueDTO[]) => ({
  facets: { craft, type: [], price: [] },
})

beforeEach(() => {
  content.mockReset()
  filesWithout()
})

describe("craftPlace", () => {
  it("writes the district the registry records first, then its state", () => {
    const place = (handle: (typeof CRAFTS)[number]["handle"]) => craftPlace(craftByHandle(handle))
    expect(place("kantha")).toBe("Birbhum, West Bengal")
    expect(place("chhau-mask-making")).toBe("Purulia, West Bengal")
    expect(place("pattachitra")).toBe("Paschim Medinipur, West Bengal")
  })

  it("writes a state alone for a craft whose district no source records", () => {
    expect(
      craftPlace({
        ...craftByHandle("pattachitra"),
        places: [{ state_code: "in-od", district: null, source: null }],
      })
    ).toBe("Odisha")
  })
})

describe("readLiveCraftRows", () => {
  it("lists the crafts with pieces for sale in the answer's order, most sold first, never sorted again", async () => {
    const rows = await readLiveCraftRows(
      stall(craftValue("sabai", 14), craftValue("kantha", 35), craftValue("dokra", 11))
    )
    expect(rows.map(({ craft, count }) => [craft.name, count])).toEqual([
      ["Sabai", 14],
      ["Kantha", 35],
      ["Dokra", 11],
    ])
  })

  it("gives each row its place in words, its district alone, its summary and its newest piece's photograph", async () => {
    const images = [photo("quilt"), photo("saree")]
    const [row] = await readLiveCraftRows(stall(craftValue("kantha", 35, { images })))
    expect(row).toEqual({
      craft: craftByHandle("kantha"),
      count: 35,
      district: "Birbhum",
      place: "Birbhum, West Bengal",
      summary: "About kantha.",
      images,
    })
  })

  it("shows the craft's own photograph alone once its file has one", async () => {
    const hero = { ...photo("making"), credit: null, requires_attribution: false }
    content.mockResolvedValue({
      hero,
      summary: "Running stitch.",
      sources: [{ title: "A book" }],
      last_updated: "2026-10-21",
      body: "",
    })
    const [row] = await readLiveCraftRows(stall(craftValue("kantha", 35)))
    expect(row?.images).toEqual([photo("making")])
  })

  it("leaves out a craft off the registry and one with no page", async () => {
    filesWithout("sabai")
    const rows = await readLiveCraftRows(
      stall(craftValue("ajrakh", 4), craftValue("sabai", 14), craftValue("kantha", 35))
    )
    expect(rows.map(({ craft }) => craft.handle)).toEqual(["kantha"])
  })

  it("keeps a row without a photograph when none of its pieces has one", async () => {
    const [row] = await readLiveCraftRows(stall(craftValue("kantha", 35, { images: [] })))
    expect(row?.images).toEqual([])
  })
})

describe("liveCraftCount", () => {
  it("counts a craft's pieces for sale from the stall's craft facet, nought when it has none", () => {
    const answer = stall(craftValue("kantha", 35))
    expect(liveCraftCount(answer, "kantha")).toBe(35)
    expect(liveCraftCount(answer, "sabai")).toBe(0)
  })
})

describe("readCraftPage", () => {
  it("gives a craft's registry entry with its content file", async () => {
    const page = await readCraftPage("dokra")
    expect(page?.craft).toBe(craftByHandle("dokra"))
    expect(page?.content.summary).toBe("About dokra.")
  })

  it("answers none for a handle no craft has, without reaching for a file, and none for a craft without one", async () => {
    expect(await readCraftPage("../../etc/passwd")).toBeNull()
    expect(await readCraftPage("Kantha")).toBeNull()
    expect(content).not.toHaveBeenCalled()
    filesWithout("kantha")
    expect(await readCraftPage("kantha")).toBeNull()
  })
})

describe("readCraftsWithPages", () => {
  it("lists the registry's crafts that have a content file, in the registry's order", async () => {
    filesWithout("sabai")
    const handles = (await readCraftsWithPages()).map((one) => one.handle)
    expect(handles).toEqual(CRAFTS.map((one) => one.handle).filter((handle) => handle !== "sabai"))
  })
})

describe("craftFigures", () => {
  it("states how many pieces are for sale, and the craft's district over its state", () => {
    expect(craftFigures(craftByHandle("kantha"), 35)).toEqual([
      { value: "35", label: "pieces for sale", href: "#pieces" },
      { value: "Birbhum", label: "West Bengal" },
    ])
    expect(craftFigures(craftByHandle("chhau-mask-making"), 1)[0]).toEqual({
      value: "1",
      label: "piece for sale",
      href: "#pieces",
    })
  })

  it("names the first recorded district of a craft of two states", () => {
    expect(craftFigures(craftByHandle("pattachitra"), 11)[1]).toEqual({
      value: "Paschim Medinipur",
      label: "West Bengal",
    })
  })

  it("leaves out a district the registry does not record", () => {
    const unplaced: Craft = {
      ...craftByHandle("pattachitra"),
      places: [{ state_code: "in-od", district: null, source: null }],
    }
    expect(craftFigures(unplaced, 2)).toEqual([
      { value: "2", label: "pieces for sale", href: "#pieces" },
    ])
  })
})

describe("craftPieces", () => {
  it("counts a craft's pieces under its registry name", () => {
    expect(craftPieces(craftByHandle("dokra"), 11)).toBe("11 Dokra pieces")
    expect(craftPieces(craftByHandle("chhau-mask-making"), 1)).toBe("1 Chhau mask making piece")
  })
})

describe("craftCount", () => {
  const kantha = craftByHandle("kantha")
  const diary = typeValue("Diary", 9, { plural: "diaries" })
  const saree = typeValue("Saree", 17, { plural: "sarees" })
  const answer = (total: number) => ({
    total,
    facets: { craft: [], type: [saree, diary], price: [] },
  })

  it('names the one item type applied and leaves the craft to the page, "9 diaries" or "1 diary"', () => {
    expect(craftCount(kantha, answer(9), { type: ["diary"] })).toBe("9 diaries")
    expect(craftCount(kantha, answer(1), { type: ["diary"] })).toBe("1 diary")
  })

  it("counts the craft's pieces under its name with no type or several applied", () => {
    expect(craftCount(kantha, answer(35), { type: [] })).toBe("35 Kantha pieces")
    expect(craftCount(kantha, answer(1), { type: [] })).toBe("1 Kantha piece")
    const two = { type: ["diary", "saree"] }
    expect(craftCount(kantha, answer(26), two)).toBe("26 Kantha pieces")
    expect(craftCount(kantha, answer(1), two)).toBe("1 Kantha piece")
  })
})

describe("craftEndPanel", () => {
  const dokra = craftByHandle("dokra")
  const kantha = craftByHandle("kantha")
  const others = ["Kantha", "Sabai", "Pattachitra", "Chhau mask making"]

  it("closes the craft's whole record with the other crafts and the way to them", () => {
    const every = { craft: dokra, outside: 0, total: 11, noun: "piece" }
    expect(craftEndPanel({ ...every, others })).toEqual({
      title: "That's every Dokra piece in the stall",
      line: "4 more crafts: Kantha, Sabai, Pattachitra and Chhau mask making.",
      action: { to: "crafts", label: "See all crafts" },
    })
    expect(craftEndPanel({ ...every, others: ["Kantha"] }).line).toBe("1 more craft: Kantha.")
    expect(craftEndPanel({ ...every, others: [] }).line).toBe(null)
  })

  it("says how many of the craft's pieces wait outside the filters, and leads to all of them", () => {
    const some = { craft: kantha, others, total: 35, noun: "piece" }
    expect(craftEndPanel({ ...some, outside: 26 })).toEqual({
      title: "That's every piece that matches",
      line: "26 more Kantha pieces wait outside your filters.",
      action: { to: "clear", label: "See all 35 Kantha pieces" },
    })
    expect(craftEndPanel({ ...some, outside: 1 }).line).toBe(
      "1 more Kantha piece waits outside your filters."
    )
  })

  it("names the item type the page counts in the title, and keeps its line and action", () => {
    expect(craftEndPanel({ craft: kantha, others, outside: 26, total: 35, noun: "diary" })).toEqual(
      {
        title: "That's every diary that matches",
        line: "26 more Kantha pieces wait outside your filters.",
        action: { to: "clear", label: "See all 35 Kantha pieces" },
      }
    )
  })
})
