import type { AboutPhotograph, ImageNote } from "@artisankatha/shared"
import type { HttpTypes } from "@medusajs/framework/types"
import { keepPreviousData, useQuery } from "@tanstack/react-query"

import { sdk } from "./sdk"

// The photographs the About editor's picker offers (ADR 0175): those of 12 pieces at a time, the
// newest piece first, as Medusa's own list of products answers them.

/** How many pieces one page has. */
export const PIECES_ON_A_PAGE = 12

/** A piece as the list answers FIELDS. Its facts are the store's own, which Medusa doesn't type. */
type Piece = Pick<HttpTypes.AdminProduct, "id" | "title" | "images"> &
  Readonly<{ product_details?: Readonly<{ image_notes: readonly ImageNote[] }> | null }>

const FIELDS = "id,title,images.id,images.url,images.rank,product_details.image_notes"

/** One photograph of a piece: which it is among the piece's, and what About takes from it. */
export type PiecePhotograph = Readonly<{
  id: string
  title: string
  position: number
  photograph: AboutPhotograph
}>

/** A piece's photographs in their order, each with its alt text, or none where the piece has none. */
const photographsOf = ({ title, images, product_details }: Piece): PiecePhotograph[] =>
  [...(images ?? [])]
    .sort((one, other) => one.rank - other.rank)
    .map(({ id, url }, at) => ({
      id,
      title,
      position: at + 1,
      photograph: {
        url,
        alt: product_details?.image_notes.find(({ image_id }) => image_id === id)?.alt ?? "",
      },
    }))

async function readPage(search: string, page: number) {
  const { products, count } = await sdk.admin.product.list({
    limit: PIECES_ON_A_PAGE,
    offset: page * PIECES_ON_A_PAGE,
    // An id starts with the moment its piece was made, and is one piece's alone. Pieces that were
    // imported together share a created_at, and Medusa sorts by nothing after it, so a page could
    // repeat a piece of the page before, or leave one out.
    order: "-id",
    fields: FIELDS,
    ...(search && { q: search }),
  })
  return { count, photographs: (products as Piece[]).flatMap(photographsOf) }
}

/** One page of the pieces a search finds, the first at 0. The page before stays while it loads. */
export const useAboutPieces = (search: string, page: number) =>
  useQuery({
    queryKey: ["about-pieces", search, page],
    queryFn: () => readPage(search, page),
    placeholderData: keepPreviousData,
    // A piece that was added a moment ago is there when the picker opens again.
    staleTime: 0,
  })
