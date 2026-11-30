import type { Metadata } from "next"

import { PIECE_GRID, PieceCard, firstRowFetch } from "@/components/piece/piece-card"
import { listPieces } from "@/lib/data/pieces"
import { pageContainer } from "@/lib/layout"

export const metadata: Metadata = { title: "All pieces" }

// Nothing of this page shows before its reads answer, so it may block (ADR 0048).
export const instant = false

/** The shop: every piece in the stall, the newest first. */
export default async function ShopPage() {
  const pieces = await listPieces(60)
  const count = pieces.length === 1 ? "1 piece" : `${pieces.length} pieces`
  return (
    <div className={`${pageContainer} py-12`}>
      <h1 className="text-h1">All pieces</h1>
      <p className="mt-3 font-bold">{count}</p>
      <ul role="list" className={`mt-8 ${PIECE_GRID}`}>
        {pieces.map((piece, index) => (
          <li key={piece.handle}>
            <PieceCard piece={piece} as="h2" fetch={firstRowFetch(index)} />
          </li>
        ))}
      </ul>
    </div>
  )
}
