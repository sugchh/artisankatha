import { ABOUT_PLACES, type AboutPlace } from "@artisankatha/shared"
import { useLayoutEffect, useMemo, useRef } from "react"

import { wordsId } from "../../lib/about-editor"
import {
  chooseOneParagraph,
  cutToLimit,
  drawIn,
  hasRoomFor,
  holdTo,
  tidy,
  typedIn,
  type TextRules,
} from "../../lib/typing"

import "./words.css"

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
  const { name, limit, paragraphs = false } = ABOUT_PLACES[place]
  const rules = useMemo<TextRules>(() => ({ limit, paragraphs }), [limit, paragraphs])
  const box = useRef<HTMLSpanElement & HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (box.current && typedIn(box.current, rules) !== words) drawIn(box.current, words, rules)
  }, [words, rules])
  // React has no event of its own for the browser's beforeinput.
  useLayoutEffect(() => {
    const typed = box.current
    const hold = (event: InputEvent) => holdTo(event, rules)
    typed?.addEventListener("beforeinput", hold)
    return () => typed?.removeEventListener("beforeinput", hold)
  }, [rules])
  const Box = paragraphs ? "div" : "span"
  return (
    <Box
      ref={box}
      id={wordsId(place)}
      className="about-words"
      role="textbox"
      aria-label={name}
      aria-multiline={paragraphs}
      data-empty={words === "" || undefined}
      contentEditable={paragraphs ? true : "plaintext-only"}
      spellCheck={false}
      // Admin's own shortcuts are letters, such as G then O for Orders, and the dashboard doesn't know
      // a plaintext-only box for a field. So it hears a key from here only with Ctrl or Cmd held.
      onKeyDown={(event) => event.ctrlKey || event.metaKey || event.stopPropagation()}
      onInput={(event) => onChange(typedIn(event.currentTarget, rules))}
      onDrop={(event) => {
        const words = event.dataTransfer.getData("text/plain")
        if (!hasRoomFor(words, event.currentTarget, rules)) event.preventDefault()
      }}
      onCompositionEnd={(event) => cutToLimit(event.currentTarget, rules)}
      onClick={({ detail }) => paragraphs && detail === 3 && chooseOneParagraph()}
      onBlur={(event) => tidy(event.currentTarget, rules)}
    />
  )
}
