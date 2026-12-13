// The old store's note under every description: a photograph's colour depends on the screen.
const COLOUR_NOTE =
  "Photographed in daylight against a grey card. Your screen may shift the colour slightly."

/**
 * "About this piece": the operator's description, a paragraph for each block of text Admin's
 * field holds, then the colour note. Its heading is an h2 drawn at the H3 size, so the page's
 * outline goes from the piece's name straight to it. The facts, the care and what's included
 * come with the catalogue's product route, slice 32.
 */
export function AboutPiece({ description }: { description: string | null }) {
  const paragraphs = (description ?? "").split(/\n{2,}/).filter((text) => text.trim() !== "")
  return (
    <section aria-labelledby="about-heading">
      <h2 id="about-heading" className="text-h3">
        About this piece
      </h2>
      <div className="mt-3 max-w-measure">
        {[...paragraphs, COLOUR_NOTE].map((text) => (
          <p key={text} className="mt-4 first:mt-0">
            {text}
          </p>
        ))}
      </div>
    </section>
  )
}
