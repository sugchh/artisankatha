import { paragraphsOf, type AboutPlace } from "@artisankatha/shared"

/**
 * One place's words as the About editor's drawing shows them. "Who runs the stall" alone has
 * paragraphs, each a `p` as on the store.
 */
export function Words({ place, words }: { place: AboutPlace; words: string }) {
  if (place !== "owner_text") return words
  return paragraphsOf(words).map((paragraph, at) => <p key={at}>{paragraph}</p>)
}
