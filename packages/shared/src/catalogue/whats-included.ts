import { capitalise, countInWords, fullStop, listInWords } from "../copy"
import type { ProductDetails, WhatsIncluded } from "./details"

// What a buyer receives, in one set of words: a piece's page, a bag line and the invoice write it.

/** A clause as a sentence: its first letter a capital, and a full stop after it. */
const sentence = (text: string) => fullStop(capitalise(text))

/**
 * What a buyer receives as a sentence: "One saree. Blouse piece not included." Counts in words up
 * to ten, the items joined with commas and "and", what isn't included a sentence of its own.
 */
export function describeWhatsIncluded(included: WhatsIncluded): string {
  if (included.items.length === 0) return ""
  const items = included.items.map(
    (row) => `${countInWords(row.quantity)} ${row.item}${row.note ? ` (${row.note})` : ""}`
  )
  const sentences = [sentence(listInWords(items))]
  if (included.excludes.length > 0) {
    sentences.push(sentence(`${listInWords(included.excludes)} not included`))
  }
  return sentences.join(" ")
}

/**
 * What a buyer receives, a sentence each: what's included, then an assorted design's note. A bag
 * line writes both; a piece's page gives each a place of its own.
 */
export function includedSentences({
  whats_included,
  is_assorted,
  assorted_note,
}: Pick<ProductDetails, "whats_included" | "is_assorted" | "assorted_note">): string[] {
  return [
    describeWhatsIncluded(whats_included),
    is_assorted && assorted_note ? fullStop(assorted_note) : "",
  ].filter((text) => text !== "")
}
