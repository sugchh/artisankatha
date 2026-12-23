import type { AboutPhotograph } from "@artisankatha/shared"

/** What fills one of the drawing's six frames, cropped as the store crops it, or an empty frame. */
export function Photograph({ at, photograph }: { at: number; photograph: AboutPhotograph | null }) {
  if (!photograph) {
    return (
      <div role="img" aria-label={`Photograph ${at + 1}, empty`} className="about-photograph" />
    )
  }
  return <img src={photograph.url} alt={photograph.alt} className="about-photograph" />
}
