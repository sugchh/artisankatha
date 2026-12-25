import { CATALOG_FACET_PHOTOS, craftByHandle, type CraftHandle } from "@artisankatha/shared"
import { describe, expect, it } from "vitest"

import { batch, card, catalogue, craftValue, photo, typeValue } from "@/lib/catalogue.fixtures"
import type { CraftRow } from "@/lib/crafts"

import { JUST_IN_PIECES, PLATE_PHOTOS, chooseHomePhotos, selectPlate } from "./home"

// The home's rules, as pure functions over the catalogue's answers, so what each section shows is
// tested without a backend. The old store's home.test.ts. Its changes, beside the names of this
// store: a batch's title names its crafts (ADR 0116); a piece's place is the owner's word, with no
// confirmation to wait for (ADR 0112), so the case of the confirmed districts is gone; and "How the
// stall works" comes with slice 46. The type rail is Shop by type, the shop's own row (ADR 0121).
// The craft tiles left the home, and the cases of their photographs with them (ADR 0177).

/** A craft with pieces for sale, as lib/crafts.ts lists it. */
const row = (handle: CraftHandle, place: string, count: number, photos: string[]): CraftRow => ({
  craft: craftByHandle(handle),
  count,
  district: place.split(", ")[0] ?? null,
  place,
  summary: `About ${handle}.`,
  images: photos.map(photo),
})
const kantha = (count: number, photos = ["kantha"]) =>
  row("kantha", "Birbhum, West Bengal", count, photos)
const dokra = row("dokra", "Bankura, West Bengal", 11, ["dokra"])

describe("selectPlate", () => {
  const newest = batch({ arrived_on: "2026-10-04", count: 35 })
  const store = catalogue({
    batches: [newest, batch({ handle: "arrived-sabai", arrived_on: "2026-09-25" })],
  })
  const kanthaPieces = ["saree", "diary", "bedspread", "case"].map((handle) =>
    card({ handle, image: photo(handle), arrived_on: newest.arrived_on })
  )
  const answer = catalogue({
    cards: kanthaPieces,
    total: 35,
    facets: { craft: [craftValue("kantha", 35)], type: [], price: [] },
  })
  const crafts = [kantha(35), dokra]

  it("heads the newest batch with its craft and day, and the craft's tradition in the lead without naming the craft again", () => {
    expect(selectPlate(store, answer, crafts)).toEqual({
      kind: "batch",
      batch: "arrived-kantha",
      heading: "Kantha, unpacked on 4\u{a0}October",
      lead: "35 pieces, from a craft of Birbhum, West Bengal.",
      photos: [photo("saree"), photo("diary"), photo("bedspread"), photo("case")],
      craft: null,
      line: "kantha",
    })
    expect(PLATE_PHOTOS).toBe(4)
  })

  it("adds the way into the craft only when the craft holds pieces beyond the batch", () => {
    // The batch is every one of Kantha's 35 pieces above, so "See the new batch" is the one way
    // into them; with 40, the craft's page lists more.
    expect(selectPlate(store, answer, [kantha(40), dokra])).toMatchObject({
      craft: { handle: "kantha", name: "Kantha", count: 40 },
    })
  })

  it("takes the operator's note as the lead, and counts a batch of two crafts without a place", () => {
    const mixed = catalogue({
      cards: kanthaPieces,
      total: 24,
      facets: {
        // Dokra sells most, so it comes first in the answer. The batch holds more Kantha.
        craft: [craftValue("dokra", 4), craftValue("kantha", 20)],
        type: [],
        price: [],
      },
    })
    expect(selectPlate(store, mixed, crafts)).toMatchObject({
      lead: "24 pieces.",
      craft: { handle: "kantha", name: "Kantha", count: 35 },
    })
    const noted = catalogue({ ...store, batches: [{ ...newest, note: "From Nanoor and Bolpur." }] })
    expect(selectPlate(noted, mixed, crafts)).toMatchObject({ lead: "From Nanoor and Bolpur." })
  })

  it("shows one photograph from each of the batch's item types, in the answer's order, before its newest pieces", () => {
    // The batch's newest pieces are spectacle cases, which "Just in" shows; the plate shows the
    // batch's range.
    const typed = catalogue({
      ...answer,
      facets: {
        ...answer.facets,
        type: [
          typeValue("Saree", 17, { images: [photo("saree")] }),
          typeValue("Diary", 9),
          typeValue("Spectacle case", 8, { images: [photo("spectacle-case")] }),
        ],
      },
      cards: [card({ handle: "case", image: photo("spectacle-case") }), ...kanthaPieces],
    })
    expect(selectPlate(store, typed, crafts)).toMatchObject({
      photos: [photo("saree"), photo("spectacle-case"), photo("diary"), photo("bedspread")],
    })
  })

  it("draws the batch's own craft's line, and none of a craft's for a batch of two or a craft without a page", () => {
    const of = (...handles: string[]) =>
      catalogue({
        ...answer,
        facets: { ...answer.facets, craft: handles.map((handle) => craftValue(handle, 3)) },
      })
    expect(selectPlate(store, of("dokra"), crafts)).toMatchObject({ line: "dokra" })
    expect(selectPlate(store, of("kantha", "dokra"), crafts)).toMatchObject({ line: null })
    expect(selectPlate(store, of("no-such-craft"), crafts)).toMatchObject({ line: null })
  })

  it("offers no craft link for a craft that has no page, and names no place for it", () => {
    const odd = catalogue({
      ...answer,
      facets: { ...answer.facets, craft: [craftValue("no-such-craft", 3)] },
    })
    expect(selectPlate(store, odd, crafts)).toMatchObject({ lead: "35 pieces.", craft: null })
  })

  it("leaves out pieces without a photograph, and shows the first alone when fewer than three have one", () => {
    const bare = (...handles: string[]) =>
      catalogue({
        ...answer,
        cards: [
          card({ handle: "a", image: null }),
          ...handles.map((handle) => card({ handle, image: photo(handle) })),
        ],
      })
    expect(selectPlate(store, bare("b"), crafts)).toMatchObject({ photos: [photo("b")] })
    // The thread has no way round two (ADR 0169). It joins three, a phone's own number.
    expect(selectPlate(store, bare("b", "c"), crafts)).toMatchObject({ photos: [photo("b")] })
    expect(selectPlate(store, bare("b", "c", "d"), crafts)).toMatchObject({
      photos: [photo("b"), photo("c"), photo("d")],
    })
  })

  it("counts the batch's pieces that can still be bought, not its sold ones", () => {
    // The batch's count in the catalogue counts a sold piece too; the plate's lead counts what
    // "See the new batch" lists.
    const sold = catalogue({ ...store, batches: [{ ...newest, count: 36 }] })
    expect(selectPlate(sold, answer, crafts)).toMatchObject({
      lead: "35 pieces, from a craft of Birbhum, West Bengal.",
    })
  })

  it("falls back to the store's own words with no batch, or a batch with no listed piece, so the home keeps its h1", () => {
    expect(selectPlate(catalogue(), null, crafts)).toEqual({ kind: "store" })
    expect(selectPlate(store, catalogue(), crafts)).toEqual({ kind: "store" })
  })
})

describe("chooseHomePhotos", () => {
  // A stall shaped like the seed's: the newest batch is Kantha's, its newest pieces are eight
  // spectacle cases, then nine sarees and two diaries, and Sabai's tray and basket are older. Every
  // facet value's photographs are its pieces', newest first, ten at most.
  const named = (prefix: string, count: number) =>
    Array.from({ length: count }, (_, index) => `${prefix}-${index}`)
  const cases = named("case", 8)
  const sarees = named("saree", 9)
  const diaries = named("diary", 2)
  const kanthaHandles = [...cases, ...sarees, ...diaries]
  const pieceCard = (handle: string) => card({ handle, image: photo(handle) })
  const typeOf = (label: string, handles: readonly string[]) =>
    typeValue(label, handles.length, {
      images: handles.slice(0, CATALOG_FACET_PHOTOS).map(photo),
    })
  const kanthaBatch = catalogue({
    cards: kanthaHandles.map(pieceCard),
    total: kanthaHandles.length,
    facets: {
      craft: [craftValue("kantha", 19)],
      type: [typeOf("Saree", sarees), typeOf("Spectacle case", cases), typeOf("Diary", diaries)],
      price: [],
    },
  })
  const stall = catalogue({
    cards: [...kanthaHandles, "tray-0", "basket-0"].map(pieceCard),
    batches: [batch({ count: 19 })],
  })
  const candidates = (key: string, handles: readonly string[]) => ({
    key,
    images: handles.slice(0, CATALOG_FACET_PHOTOS).map(photo),
  })
  const types = [
    candidates("saree", sarees),
    candidates("spectacle-case", cases),
    candidates("diary", diaries),
    candidates("basket", ["basket-0"]),
    candidates("tray", ["tray-0"]),
  ]

  // The plate shows the batch's range, its lead the LCP image.
  const plate = [photo("saree-0"), photo("case-0"), photo("diary-0")]

  it("shows each photograph once in the order of importance: the plate's, Just in's and the type rail's", () => {
    expect(selectPlate(stall, kanthaBatch, [kantha(19)])).toMatchObject({
      photos: [...plate, photo("case-1")],
    })
    const chosen = chooseHomePhotos({ plate, cards: stall.cards, types })
    // Just in passes over the plate's spectacle case to the next six.
    expect(chosen.justIn.map((piece) => piece.handle)).toEqual(cases.slice(1, 7))
    // Each type's tile takes its first photograph that neither section shows. A type carries as many
    // as the two can show between them (ADR 0177).
    expect(CATALOG_FACET_PHOTOS).toBe(PLATE_PHOTOS + JUST_IN_PIECES)
    expect(chosen.types).toEqual(
      new Map([
        ["saree", photo("saree-1")],
        ["spectacle-case", photo("case-7")],
        ["diary", photo("diary-1")],
        ["basket", photo("basket-0")],
        ["tray", photo("tray-0")],
      ])
    )
  })

  it("fills Just in with pieces the plate shows rather than show fewer, after every other", () => {
    const few = ["saree-0", "case-0", "diary-0", "saree-1"].map(pieceCard)
    const chosen = chooseHomePhotos({ plate, cards: few, types: [] })
    expect(chosen.justIn.map((piece) => piece.handle)).toEqual([
      "saree-1",
      "saree-0",
      "case-0",
      "diary-0",
    ])
    expect(JUST_IN_PIECES).toBe(6)
  })

  it("keeps the newest six for Just in when the plate shows the store's own words", () => {
    const cards = named("piece", 8).map(pieceCard)
    expect(chooseHomePhotos({ plate: [], cards, types: [] }).justIn).toEqual(cards.slice(0, 6))
  })

  it("still shows a type's one listed piece on its tile when Just in shows it too", () => {
    const cards = ["saree-0", "dokra-owl"].map(pieceCard)
    const chosen = chooseHomePhotos({
      plate: [],
      cards,
      types: [candidates("figurine", ["dokra-owl"])],
    })
    expect(chosen.types.get("figurine")).toEqual(photo("dokra-owl"))
  })

  it("leaves a type's well empty only when it has no photograph", () => {
    const chosen = chooseHomePhotos({
      plate,
      cards: stall.cards,
      types: [{ key: "hat", images: [] }, ...types],
    })
    expect(chosen.types.get("hat")).toBeNull()
  })
})
