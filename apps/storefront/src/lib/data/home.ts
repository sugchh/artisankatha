import type { CatalogImageDTO, CatalogTypeFacetValueDTO } from "@artisankatha/shared"
import { connection } from "next/server"

import { cardPiece } from "@/lib/catalogue"
import { readStallStatements, type StallStatement } from "@/lib/content"
import { readLiveCraftRows, type CraftRow } from "@/lib/crafts"
import { catalogPage, storeToday } from "@/lib/data/pieces"
import { chooseHomePhotos, selectPlate, type HomePlate } from "@/lib/home"
import type { Piece } from "@/lib/piece"

/** What the home's sections show, each photograph once among them (lib/home.ts). */
export type Home = Readonly<{
  plate: HomePlate
  /** "Just in at the stall": the newest pieces the plate doesn't show. None in an empty stall. */
  justIn: readonly Piece[]
  /** The crafts with pieces for sale, most sold first. */
  crafts: readonly CraftRow[]
  /** The photograph each craft's tile shows, by the craft's handle. */
  craftPhotos: ReadonlyMap<string, CatalogImageDTO | null>
  /** Shop by type: the item types with pieces for sale, most sold first, each with one photograph. */
  types: readonly CatalogTypeFacetValueDTO[]
  /** "How the stall works", the home's three short statements, from content/about.md. */
  statements: readonly StallStatement[]
}>

/**
 * The home: the stall's first page, for its pieces, its crafts, its item types and its newest batch,
 * and that batch's own first page, two entries the shop shares. A batch is read only when the stall
 * has one, and the crafts' names and places ship with the release.
 */
export async function readHome(): Promise<Home> {
  await connection()
  const stall = await catalogPage({})
  const newest = stall.batches[0]
  const [batch, crafts, statements] = await Promise.all([
    newest ? catalogPage({ batch: newest.handle }) : null,
    readLiveCraftRows(stall),
    readStallStatements(),
  ])
  const plate = selectPlate(stall, batch, crafts)
  const chosen = chooseHomePhotos({
    plate: plate.kind === "batch" ? plate.photos : [],
    cards: stall.cards,
    crafts: crafts.map(({ craft, images }) => ({ key: craft.handle, images })),
    types: stall.facets.type,
  })
  const today = storeToday()
  return {
    plate,
    justIn: chosen.justIn.map((card) => cardPiece(card, today)),
    crafts,
    craftPhotos: chosen.crafts,
    types: stall.facets.type.map((type) => {
      const photo = chosen.types.get(type.key)
      return { ...type, images: photo ? [photo] : [] }
    }),
    statements,
  }
}
