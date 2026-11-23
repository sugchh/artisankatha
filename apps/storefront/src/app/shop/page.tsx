import type { Metadata } from "next"

import { PieceCard, type PhotoFetch } from "@/components/piece/piece-card"
import { listPieces } from "@/lib/data/pieces"
import { pageContainer } from "@/lib/layout"

export const metadata: Metadata = { title: "All pieces" }

// Two cards across on a phone, three from 640 px and four from 1,024 px.
const GRID =
  "mt-8 grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 sm:gap-x-5 sm:gap-y-7 md:gap-y-8 lg:grid-cols-4 lg:gap-x-6"

// The first two cards are a phone's first row, and the first four are a wide screen's.
const fetchAt = (index: number): PhotoFetch => (index < 2 ? "high" : index < 4 ? "eager" : "lazy")

/** The shop: every piece in the stall, the newest first. */
export default async function ShopPage() {
  const pieces = await listPieces(60)
  const count = pieces.length === 1 ? "1 piece" : `${pieces.length} pieces`
  return (
    <div className={`${pageContainer} py-12`}>
      <h1 className="text-h1">All pieces</h1>
      <p className="mt-3 font-bold">{count}</p>
      <ul role="list" className={GRID}>
        {pieces.map((piece, index) => (
          <li key={piece.handle}>
            <PieceCard piece={piece} fetch={fetchAt(index)} />
          </li>
        ))}
      </ul>
    </div>
  )
}
