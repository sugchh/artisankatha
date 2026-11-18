import { formatINR } from "@artisankatha/shared"

import { listPieces } from "@/lib/data/pieces"

export default async function Home() {
  const pieces = await listPieces()
  return (
    <div className="mx-auto max-w-page px-5 py-12 md:px-8 lg:px-10 xl:px-16">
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
    </div>
  )
}
