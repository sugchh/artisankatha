import {
  formatDay,
  pieces,
  type CatalogCardDTO,
  type CatalogImageDTO,
  type CatalogPhotoFacetValueDTO,
  type CatalogResultDTO,
} from "@artisankatha/shared"

import type { CraftRow } from "@/lib/crafts"

// The home's rules, as pure functions over the catalogue's answers and the rows of crafts, so what
// each section shows is tested without a backend. readHome in lib/data/home.ts reads the answers
// and calls these, and the sections in components/editorial draw what they return.

/** The plate shows four of its batch's photographs, or three, or the first alone. */
export const PLATE_PHOTOS = 4
/** The fewest its thread joins, and as many as a phone shows (ADR 0169). */
const PLATE_PHOTOS_LEAST = 3
/** "Just in at the stall" holds six pieces, of which four show where its rows are not three across. */
export const JUST_IN_PIECES = 6

/**
 * What the plate draws: the newest arrival batch in its own photographs and words, with the way
 * into the batch and, while its craft has pieces beyond it, the way into the craft; or, with no
 * batch to head the home, the store's own words, so the home keeps its one h1.
 */
export type HomePlate = Readonly<
  | {
      kind: "batch"
      /** The batch's handle, which "See the new batch" lists the shop by. */
      batch: string
      heading: string
      lead: string
      photos: readonly CatalogImageDTO[]
      /** The batch's craft, with the count of every piece its page lists; null for no link. */
      craft: Readonly<{ handle: string; name: string; count: number }> | null
      /** The handle of the craft whose thread joins the photographs; null for a batch of several. */
      line: string | null
    }
  | { kind: "store" }
>

/**
 * The plate over the stall's answer, for its newest batch, that batch's own answer, its pieces
 * newest first, and the crafts with a page. The heading names the batch and its day ("Kantha,
 * unpacked on 11 December": a batch's title names its craft). The lead is the operator's note on
 * the batch, else how many of its pieces can still be bought and, for a batch of one craft, where
 * that craft is at home, without naming it again: "35 pieces, from a craft of Birbhum, West
 * Bengal." The craft's link follows "See the new batch" only while the craft has more pieces than
 * the batch: otherwise both would lead to the same ones. A batch whose pieces have all sold lists
 * none, and the store's words stand in.
 */
export function selectPlate(
  stall: Pick<CatalogResultDTO, "batches">,
  answer: Pick<CatalogResultDTO, "cards" | "facets" | "total"> | null,
  crafts: readonly CraftRow[]
): HomePlate {
  const batch = stall.batches[0]
  if (!batch || !answer || answer.cards.length === 0) return { kind: "store" }
  const rowOf = (value: CatalogPhotoFacetValueDTO | undefined) =>
    crafts.find(({ craft }) => craft.handle === value?.key)
  const [only, ...others] = answer.facets.craft
  const tradition = others.length === 0 ? rowOf(only) : undefined
  const top = mostHeld(answer.facets.craft)
  const way = rowOf(top)
  return {
    kind: "batch",
    batch: batch.handle,
    heading: `${batch.title}, unpacked on ${formatDay(batch.arrived_on)}`,
    lead:
      batch.note ??
      `${pieces(answer.total)}${tradition ? `, from a craft of ${tradition.place}` : ""}.`,
    photos: platePhotos(answer),
    craft:
      way && top && way.count > top.count
        ? { handle: way.craft.handle, name: way.craft.name, count: way.count }
        : null,
    line: tradition?.craft.handle ?? null,
  }
}

/** The craft most of a batch's pieces are of: its answer puts the crafts in order by sales. */
function mostHeld(crafts: readonly CatalogPhotoFacetValueDTO[]) {
  return crafts.toSorted((one, other) => other.count - one.count)[0]
}

/**
 * The batch's photographs: the newest piece's of each of its item types, then its newest pieces' to
 * fill four, so the plate shows the batch's range rather than the pieces "Just in" opens with. One
 * photograph once; and with fewer than three, the first alone: the thread has no way round two.
 */
function platePhotos({
  cards,
  facets,
}: Pick<CatalogResultDTO, "cards" | "facets">): CatalogImageDTO[] {
  const byAddress = new Map<string, CatalogImageDTO>()
  for (const image of [
    ...facets.type.map(({ images }) => images[0]),
    ...cards.map((card) => card.image),
  ]) {
    if (image && !byAddress.has(image.url)) byAddress.set(image.url, image)
  }
  return [...byAddress.values()].slice(0, byAddress.size < PLATE_PHOTOS_LEAST ? 1 : PLATE_PHOTOS)
}

/** What a tile could show: a craft's or an item type's photographs, its newest piece's first. */
type TileCandidates = Readonly<{ key: string; images: readonly CatalogImageDTO[] }>

/** The photograph each tile shows, by its craft's or its type's key; null for an empty well. */
type TilePhotos = ReadonlyMap<string, CatalogImageDTO | null>

/**
 * The home shows each photograph once, as the old store does (its ADR-300). The sections choose in
 * their order of importance: the plate first, whose lead is the home's largest paint, then "Just
 * in", then the craft tiles, then Shop by type, which stands first on the page and chooses last: its
 * tiles are the smallest. Just in takes the six newest pieces that the plate doesn't show, and only
 * then the plate's own, so it keeps its six. A tile takes its first photograph that no section before
 * it shows, and its newest of all rather than an empty well. A craft's value carries ten, which the
 * plate and Just in can show between them, so a craft's tile looks on through the page's cards.
 */
export function chooseHomePhotos({
  plate,
  cards,
  crafts,
  types,
}: Readonly<{
  /** The photographs the plate shows; none for the store's own words. */
  plate: readonly CatalogImageDTO[]
  /** The stall's first page, newest first. */
  cards: readonly CatalogCardDTO[]
  crafts: readonly TileCandidates[]
  types: readonly TileCandidates[]
}>): Readonly<{ justIn: readonly CatalogCardDTO[]; crafts: TilePhotos; types: TilePhotos }> {
  const shown = new Set(plate.map(({ url }) => url))
  const onPlate = ({ image }: CatalogCardDTO) => image !== null && shown.has(image.url)
  const justIn = [...cards.filter((card) => !onPlate(card)), ...cards.filter(onPlate)].slice(
    0,
    JUST_IN_PIECES
  )
  for (const { image } of justIn) if (image) shown.add(image.url)
  const choose = (tiles: readonly TileCandidates[]): TilePhotos =>
    new Map(
      tiles.map(({ key, images }) => {
        const photo = images.find(({ url }) => !shown.has(url)) ?? images[0] ?? null
        if (photo) shown.add(photo.url)
        return [key, photo]
      })
    )
  const cardsOf = (handle: string) =>
    cards.flatMap(({ craft, image }) => (craft.handle === handle && image ? [image] : []))
  // The craft tiles choose before Shop by type.
  const craftPhotos = choose(
    crafts.map(({ key, images }) => ({ key, images: [...images, ...cardsOf(key)] }))
  )
  return { justIn, crafts: craftPhotos, types: choose(types) }
}
