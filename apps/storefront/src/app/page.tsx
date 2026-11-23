import { formatINR } from "@artisankatha/shared"
import Link from "next/link"
import { listPieces } from "@/lib/data/pieces"
import { pageContainer } from "@/lib/layout"

export default async function Home() {
  const pieces = await listPieces(4)
  return (
    <div className={`${pageContainer} py-12`}>
      <h1 className="text-h1">ArtisanKatha</h1>
      <h2 className="mt-12 text-h2">Just in at the stall</h2>
      {pieces.length === 0 ? (
        <p className="mt-6 text-dust">The stall has no pieces yet.</p>
      ) : (
        <ul role="list" className="mt-6 grid gap-4">
          {pieces.map((piece) => (
            <li key={piece.handle}>
              <span className="block font-medium">{piece.title}</span>
              <span className="block text-lead font-bold tabular-nums">
                {formatINR(piece.price)}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-8">
        <Link href="/shop">See everything new</Link>
      </p>
    </div>
  )
}
