import {
  CRAFTS,
  craftByHandle,
  findIndianState,
  type CatalogImageDTO,
  type CatalogPhotoFacetValueDTO,
  type Craft,
} from "@artisankatha/shared"

import { readCraftContent, type CraftContentDTO } from "@/lib/content"
import { listInWords, pieceNoun } from "@/lib/copy"
import { countedType, listingCount, type AppliedFilters, type Counted } from "@/lib/listing"

// The crafts as the storefront shows them: the registry's entry, the craft's content file and the
// catalogue's craft facet, put together by plain functions. A page reads its catalogue, then calls
// these, so a list of crafts costs the backend no read of its own.

/** What a craft's page shows: the registry's entry and the craft's content file. */
export type CraftPageData = Readonly<{ craft: Craft; content: CraftContentDTO }>

/**
 * The craft whose page a handle names, or null when no craft has the handle or the craft has no
 * content file: the page then answers not found. The registry answers first, so a text from an
 * address never reaches the disk.
 */
export async function readCraftPage(handle: string): Promise<CraftPageData | null> {
  const craft = craftByHandle(handle)
  if (!craft) return null
  const content = await readCraftContent(craft.handle)
  return content && { craft, content }
}

/** The crafts that have a page, in the registry's order: the sitemap's. */
export async function readCraftsWithPages(): Promise<Craft[]> {
  const pages = await Promise.all(CRAFTS.map(({ handle }) => readCraftPage(handle)))
  return pages.flatMap((page) => (page ? [page.craft] : []))
}

/**
 * Where a craft is at home: the district the registry records first and its state, or the first
 * state alone for a craft whose district no source records.
 */
export function craftHome({ places }: Pick<Craft, "places">): Readonly<{
  district: string | null
  state: string
}> {
  const place = places.find(({ district }) => district !== null) ?? places[0]
  return {
    district: place.district,
    state: findIndianState(place.state_code)?.name ?? place.state_code,
  }
}

/** A craft's home in words, as its tile, its card and the crafts index write it: "Birbhum, West Bengal". */
export function craftPlace(craft: Pick<Craft, "places">): string {
  const { district, state } = craftHome(craft)
  return district === null ? state : `${district}, ${state}`
}

/** A catalogue answer, as far as the lists of crafts read it. */
type WithCrafts = Readonly<{
  facets: Readonly<{ craft: readonly CatalogPhotoFacetValueDTO[] }>
}>

/** One craft of a list: the crafts index, the menu and the home draw their crafts from these. */
export type CraftRow = Readonly<{
  craft: Craft
  /** How many of its pieces are for sale. */
  count: number
  /** Its home district alone, "Birbhum", for a row with room for one name. */
  district: string | null
  /** Its home in words: "Birbhum, West Bengal". */
  place: string
  /** What the craft is, in one sentence, from its content file. */
  summary: string
  /**
   * The photographs it could show, the first of them the one it shows; the home passes over one it
   * shows already. None when none of its pieces has one.
   */
  images: readonly CatalogImageDTO[]
}>

/**
 * The crafts with pieces for sale and a page of their own, in the order of the stall's own answer,
 * the one with no filter: most sold first, then most held, then by name. That answer holds no craft
 * without a piece for sale. Nothing here sorts them again. A row's photographs are its newest
 * pieces' own, from the answer, or the craft's own photograph alone once its content file has one.
 */
export async function readLiveCraftRows({ facets }: WithCrafts): Promise<CraftRow[]> {
  const rows = await Promise.all(
    facets.craft.map(async ({ key, count, images: pieces }): Promise<CraftRow | null> => {
      const page = await readCraftPage(key)
      if (!page) return null
      const { craft, content } = page
      const { hero, summary } = content
      return {
        craft,
        count,
        district: craftHome(craft).district,
        place: craftPlace(craft),
        summary,
        images: hero ? [{ url: hero.url, alt: hero.alt }] : pieces,
      }
    })
  )
  return rows.filter((row) => row !== null)
}

/** How many of a craft's pieces are for sale, from the stall's own craft facet. */
export function liveCraftCount({ facets }: WithCrafts, handle: string): number {
  return facets.craft.find(({ key }) => key === handle)?.count ?? 0
}

/** The id of the section that lists a craft's pieces, under its story: every link to them lands there. */
export const CRAFT_PIECES = "pieces"

/** One figure of a craft's page: a number or a name over its label, and where it leads, if anywhere. */
export type CraftFigure = Readonly<{ value: string; label: string; href?: `#${string}` }>

/**
 * A craft's figures: how many of its pieces are for sale, which leads to them, then its district
 * over its state.
 */
export function craftFigures(craft: Pick<Craft, "places">, count: number): CraftFigure[] {
  const { district, state } = craftHome(craft)
  return [
    { value: String(count), label: `${pieceNoun(count)} for sale`, href: `#${CRAFT_PIECES}` },
    ...(district === null ? [] : [{ value: district, label: state }]),
  ]
}

/** A count of a craft's pieces under its name: "11 Dokra pieces". */
export function craftPieces({ name }: Pick<Craft, "name">, count: number): string {
  return `${count} ${name} ${pieceNoun(count)}`
}

/**
 * What a craft's page counts, over its pieces: "35 Kantha pieces", or "9 diaries" under one item
 * type, since the page already names the craft.
 */
export function craftCount(
  craft: Pick<Craft, "name">,
  answer: Counted,
  filters: Pick<AppliedFilters, "type">
): string {
  return countedType(answer, filters)
    ? listingCount(answer, filters)
    : craftPieces(craft, answer.total)
}

/** What the panel after a listing's last piece says, and where its one action leads. */
export type EndPanelCopy = Readonly<{
  title: string
  line: string | null
  /** To the crafts index, or to this listing with its filters cleared. */
  action: Readonly<{ to: "crafts" | "clear"; label: string }>
}>

/**
 * The end panel of a craft's page (DESIGN.md). Once every piece of the craft is listed it names the
 * other crafts with pieces for sale and leads to the crafts index. Under filters it says how many of
 * the craft's pieces they leave out, and leads to all of them.
 */
export function craftEndPanel({
  craft,
  others,
  outside,
  total,
  noun,
}: {
  craft: Pick<Craft, "name">
  /** The names of the other crafts with pieces for sale. */
  others: readonly string[]
  /** How many of the craft's pieces the filters leave out. */
  outside: number
  /** How many pieces of the craft are for sale. */
  total: number
  /** What the page counts, for one of them: "diary", otherwise "piece". */
  noun: string
}): EndPanelCopy {
  if (outside > 0) {
    const waits = outside === 1 ? "waits" : "wait"
    return {
      title: `That's every ${noun} that matches`,
      line: `${outside} more ${craft.name} ${pieceNoun(outside)} ${waits} outside your filters.`,
      action: { to: "clear", label: `See all ${craftPieces(craft, total)}` },
    }
  }
  const more = others.length === 1 ? "1 more craft" : `${others.length} more crafts`
  return {
    title: `That's every ${craft.name} piece in the stall`,
    line: others.length === 0 ? null : `${more}: ${listInWords(others)}.`,
    action: { to: "crafts", label: "See all crafts" },
  }
}
