// Typing over a text where it stands on the page (ADR 0175): only plain text goes in, it is never
// longer than its place takes, and it has paragraphs only where the place does. The browser types,
// moves the caret and undoes. These read its box, draw it, and stop or change what would go in.
//
// `document.execCommand` is the one way to change such a box that the browser can undo. The standards
// call it obsolete, and every browser has it.

/** What a text may be: how many letters it takes, and whether it has paragraphs, each a `p`. */
export type TextRules = Readonly<{ limit: number; paragraphs: boolean }>

const LINE_BREAK = "\n"
/** What stands between two paragraphs of a text. */
const BETWEEN_PARAGRAPHS = "\n\n"

/** What stands inside a box, or inside a part of one, as text. */
function textIn(inside: Node, { paragraphs }: TextRules): string {
  return paragraphs
    ? [...inside.childNodes].map((paragraph) => paragraph.textContent).join(BETWEEN_PARAGRAPHS)
    : (inside.textContent ?? "")
}

/** What was typed in a box, as it is saved. */
export const typedIn = (box: HTMLElement, rules: TextRules) => textIn(box, rules)

/** Draws a text in its box. An empty one with paragraphs has an empty paragraph to type in. */
export function drawIn(box: HTMLElement, text: string, { paragraphs }: TextRules) {
  if (!paragraphs) {
    box.textContent = text
    return
  }
  box.replaceChildren(
    ...text.split(BETWEEN_PARAGRAPHS).map((words) => {
      const paragraph = document.createElement("p")
      paragraph.append(words || document.createElement("br"))
      return paragraph
    })
  )
}

/** How many letters there is room for, once those that are chosen are typed over. */
function roomIn(box: HTMLElement, rules: TextRules): number {
  const chosen = getSelection()?.getRangeAt(0).cloneContents()
  chosen?.normalize()
  const freed = chosen ? textIn(chosen, rules).length : 0
  return rules.limit - textIn(box, rules).length + freed
}

/** Holds what the operator is about to type to the rules of its place. */
export function holdTo(event: InputEvent, rules: TextRules) {
  const box = event.currentTarget as HTMLElement
  if (event.inputType === "insertText" && (event.data ?? "").length <= roomIn(box, rules)) return
  if (/^(delete|history)/.test(event.inputType)) return
  event.preventDefault()
}
