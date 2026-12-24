import { ABOUT_PLACES, paragraphsOf, type AboutPlace } from "@artisankatha/shared"
import { useLayoutEffect, useRef } from "react"

import "./words.css"

/** The one place with paragraphs, each a `p` as on the store. */
const hasParagraphs = (place: AboutPlace) => place === "owner_text"

/** What stands in a place's box. */
const readFrom = (box: HTMLElement, paragraphs: boolean) =>
  paragraphs
    ? [...box.childNodes].map((paragraph) => paragraph.textContent).join("\n\n")
    : box.textContent

function drawIn(box: HTMLElement, words: string, paragraphs: boolean) {
  if (!paragraphs) {
    box.textContent = words
    return
  }
  box.replaceChildren(
    ...paragraphsOf(words).map((paragraph) => {
      const drawn = document.createElement("p")
      drawn.textContent = paragraph
      return drawn
    })
  )
}

/**
 * One place's words in the About editor's drawing, which the operator types over where they stand.
 * React draws the box and never what is in it: the browser does while the operator types, and this
 * does when the words change in any other way.
 */
export function Words({
  place,
  words,
  onChange,
}: {
  place: AboutPlace
  words: string
  onChange: (words: string) => void
}) {
  const box = useRef<HTMLSpanElement & HTMLDivElement>(null)
  const paragraphs = hasParagraphs(place)
  useLayoutEffect(() => {
    if (box.current && readFrom(box.current, paragraphs) !== words) {
      drawIn(box.current, words, paragraphs)
    }
  }, [words, paragraphs])
  const Box = paragraphs ? "div" : "span"
  return (
    <Box
      ref={box}
      className="about-words"
      role="textbox"
      aria-label={ABOUT_PLACES[place].name}
      aria-multiline={paragraphs}
      contentEditable={paragraphs ? true : "plaintext-only"}
      suppressContentEditableWarning
      spellCheck={false}
      onInput={(event) => onChange(readFrom(event.currentTarget, paragraphs))}
    />
  )
}
