import { formatINR } from "@artisankatha/shared"

import { listPieces } from "@/lib/data/pieces"

export default async function Home() {
  const pieces = await listPieces()
  return (
    <>
      <h1>ArtisanKatha</h1>
      <h2>Just in at the stall</h2>
      {pieces.length === 0 ? (
        <p>The stall has no pieces yet.</p>
      ) : (
        <ul>
          {pieces.map((piece) => (
            <li key={piece.handle}>
              <span>{piece.title}</span> <span>{formatINR(piece.price)}</span>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
