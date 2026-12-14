import { describe, expect, it } from "vitest"

import { card } from "@/lib/catalogue.fixtures"

import { plateHandles, selectPlate } from "./home"

// The plate's rule over the catalogue's answers: the stall's, for its newest batch, and that
// batch's own, its pieces newest first.

const KANTHA = {
  handle: "arrived-kantha",
  title: "Kantha",
  arrived_on: "2026-12-11",
  note: null,
  count: 35,
}
const SABAI = { ...KANTHA, handle: "arrived-sabai", title: "Sabai", arrived_on: "2026-12-02" }

const piece = (n: number) =>
  card({
    handle: `piece-${n}`,
    image: { url: `https://media.localhost/piece-${n}.webp`, alt: `Piece ${n} from the front` },
  })

describe("selectPlate", () => {
  it("heads the home with the newest batch: its day, its count, its three newest photographs", () => {
    const plate = selectPlate(
      { batches: [KANTHA, SABAI] },
      { cards: [1, 2, 3, 4].map(piece), total: 35 }
    )

    expect(plate).toEqual({
      kind: "batch",
      batch: "arrived-kantha",
      heading: "Kantha, unpacked on 11 December",
      lead: "35 pieces.",
      photos: [1, 2, 3].map((n) => ({
        url: `https://media.localhost/piece-${n}.webp`,
        alt: `Piece ${n} from the front`,
        handle: `piece-${n}`,
      })),
    })
    expect(plateHandles(plate)).toEqual(new Set(["piece-1", "piece-2", "piece-3"]))
  })

  it("says the operator's note on the batch in place of its count, and skips a piece with no photograph", () => {
    const plate = selectPlate(
      { batches: [{ ...KANTHA, note: "From Nanoor and Bolpur." }] },
      { cards: [card({ image: null }), piece(2)], total: 2 }
    )

    expect(plate).toMatchObject({ lead: "From Nanoor and Bolpur." })
    expect(plate.kind === "batch" && plate.photos.map((photo) => photo.handle)).toEqual(["piece-2"])
  })

  it("shows the newest photograph alone when the batch has fewer than three", () => {
    const plate = selectPlate({ batches: [KANTHA] }, { cards: [piece(1), piece(2)], total: 2 })
    expect(plate.kind === "batch" && plate.photos.map((photo) => photo.handle)).toEqual(["piece-1"])
    // Just in leaves out only the photograph the plate shows.
    expect(plateHandles(plate)).toEqual(new Set(["piece-1"]))
  })

  it("keeps the store's own words with no batch, or a batch whose pieces have all sold", () => {
    expect(selectPlate({ batches: [] }, null)).toEqual({ kind: "store" })
    expect(selectPlate({ batches: [KANTHA] }, { cards: [], total: 0 })).toEqual({ kind: "store" })
    expect(plateHandles({ kind: "store" })).toEqual(new Set())
  })
})
