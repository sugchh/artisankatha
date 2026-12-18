import { FactsList } from "@/components/piece/facts-list"
import type { FactRow } from "@/lib/product"

// The old store's note under every description: a photograph's colour depends on the screen.
const COLOUR_NOTE =
  "Photographed in daylight against a grey card. Your screen may shift the colour slightly."

/**
 * "About this piece": the operator's description, a paragraph for each block of text Admin's
 * field holds, then the colour note, then the facts list: the piece's facts, what's included and
 * its care (ADR 0114). Its heading is an h2 drawn at the H3 size, so the page's outline goes from
 * the piece's name straight to it.
 */
export function AboutPiece({
  description,
  rows,
}: {
  description: string | null
  rows: readonly FactRow[]
}) {
  const paragraphs = (description ?? "").split(/\n{2,}/).filter((text) => text.trim() !== "")
  return (
    <section aria-labelledby="about-heading">
      <h2 id="about-heading" className="text-h3">
        About this piece
      </h2>
      <div className="mt-3 max-w-measure">
        {/* A description may say one thing twice, so paragraphs are told apart by their place. */}
        {[...paragraphs, COLOUR_NOTE].map((text, index) => (
          <p key={index} className="mt-4 first:mt-0">
            {text}
          </p>
        ))}
      </div>
      <FactsList rows={rows} className="mt-4 max-w-measure" />
    </section>
  )
}
