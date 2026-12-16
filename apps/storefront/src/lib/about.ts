import type { CatalogImageDTO, CatalogResultDTO } from "@artisankatha/shared"

/** The photographs About opens with: the trio's lead and its pair. */
const OPENING = 3

/**
 * The photographs of About's opening, from the stall's first page: the newest piece's of each kind
 * of piece, the kinds with the most pieces first, so they show the range of what the stall sells,
 * then the newest pieces' to fill three. None twice, and none that a craft's tile under them shows.
 */
export function aboutPhotographs(
  { facets, cards }: Pick<CatalogResultDTO, "facets" | "cards">,
  shown: readonly (CatalogImageDTO | null)[]
): CatalogImageDTO[] {
  const kinds = facets.type
    .toSorted((one, other) => other.count - one.count)
    .map(({ images }) => images[0] ?? null)
  const used = new Set(shown.map((photo) => photo?.url))
  const opening: CatalogImageDTO[] = []
  for (const photo of [...kinds, ...cards.map(({ image }) => image)]) {
    if (opening.length === OPENING) break
    if (!photo || used.has(photo.url)) continue
    used.add(photo.url)
    opening.push(photo)
  }
  return opening
}
