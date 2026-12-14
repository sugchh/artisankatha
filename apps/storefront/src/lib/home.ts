import { formatDay, type CatalogResultDTO } from "@artisankatha/shared"

import { pieces } from "@/lib/copy"

// The home's plate, as a pure function over two catalogue answers, so what it shows is tested
// without a backend. readPlate in lib/data/pieces.ts reads the answers, and components/editorial/plate.tsx draws
// what this returns.

/** The plate shows its batch's lead photograph and two beside it, or the lead alone. */
const PLATE_PHOTOS = 3

/** A photograph the plate shows: its address, its words for a screen reader, and its piece. */
export type PlatePhoto = Readonly<{ url: string; alt: string; handle: string }>

/**
 * What the plate draws: the newest arrival batch in its own photographs and words, with the way
 * into the batch; or, with no batch to head the home, the store's own words, so the home keeps its
 * one h1.
 */
export type HomePlate = Readonly<
  | {
      kind: "batch"
      /** The batch's handle, which "See the new batch" lists the shop by. */
      batch: string
      heading: string
      lead: string
      photos: readonly PlatePhoto[]
    }
  | { kind: "store" }
>

/**
 * The plate over the stall's answer, for its newest batch, and that batch's own answer, its pieces
 * newest first. The heading names the batch and its day ("Kantha, unpacked on 11 December": a
 * batch's title names its craft); the lead is the operator's note on the batch, else how many of
 * its pieces can still be bought; the photographs are its three newest pieces', or its newest
 * alone. A batch whose pieces have all sold lists none, and the store's words stand in.
 */
export function selectPlate(
  stall: Pick<CatalogResultDTO, "batches">,
  answer: Pick<CatalogResultDTO, "cards" | "total"> | null
): HomePlate {
  const batch = stall.batches[0]
  if (!batch || !answer || answer.cards.length === 0) return { kind: "store" }
  return {
    kind: "batch",
    batch: batch.handle,
    heading: `${batch.title}, unpacked on ${formatDay(batch.arrived_on)}`,
    lead: batch.note ?? `${pieces(answer.total)}.`,
    photos: platePhotos(answer.cards),
  }
}

/**
 * The batch's three newest photographs, or its newest alone when it has fewer than three: the
 * trio has no shape for two.
 */
function platePhotos(cards: CatalogResultDTO["cards"]): PlatePhoto[] {
  const photos = cards.flatMap(({ image, handle }) => (image ? [{ ...image, handle }] : []))
  return photos.slice(0, photos.length < PLATE_PHOTOS ? 1 : PLATE_PHOTOS)
}

/** The pieces the plate shows, which Just in leaves until last, so each photograph shows once. */
export function plateHandles(plate: HomePlate): ReadonlySet<string> {
  return new Set(plate.kind === "batch" ? plate.photos.map((photo) => photo.handle) : [])
}
