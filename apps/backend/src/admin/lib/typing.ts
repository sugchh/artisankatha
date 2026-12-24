import { isBlank, paragraphsOf } from "@artisankatha/shared"

// Typing over a text where it stands on the page (ADR 0175): only plain text goes in, it is never
// longer than its place takes, and it has paragraphs only where the place does. The browser types,
// moves the caret and undoes. These read a text's box, draw it, and decide what may go in.
//
// What goes in from here goes through `document.execCommand`, which leaves the caret after it and
// which the browser can undo. The standards call it obsolete and name nothing in its place.

/** What a text may be: how many letters it takes, and whether it has paragraphs, each a `p`. */
export type TextRules = Readonly<{ limit: number; paragraphs: boolean }>

/** What stands between two paragraphs of a text, and counts among its letters. */
const BETWEEN_PARAGRAPHS = "\n\n"

/** What stands inside a box, or inside a part of one, to its last space. */
const textIn = (inside: Node, { paragraphs }: TextRules): string =>
  paragraphs
    ? [...inside.childNodes].map((paragraph) => paragraph.textContent).join(BETWEEN_PARAGRAPHS)
    : (inside.textContent ?? "")

/**
 * A text as the store shows it: no space at its ends, none beside another, no empty paragraph, and
 * nothing at all where it holds only characters that nobody sees.
 */
const asShown = (text: string, { paragraphs }: TextRules): string =>
  (paragraphs ? paragraphsOf(text) : [text])
    .map((words) => (isBlank(words) ? "" : words.replace(/\s+/g, " ").trim()))
    .join(BETWEEN_PARAGRAPHS)

/** What was typed in a box, as it is saved. */
export const typedIn = (box: HTMLElement, rules: TextRules) => asShown(textIn(box, rules), rules)

/** Draws a text in its box. An empty one with paragraphs has an empty paragraph to type in. */
export function drawIn(box: HTMLElement, text: string, rules: TextRules) {
  const shown = asShown(text, rules)
  if (!rules.paragraphs) {
    box.textContent = shown
    return
  }
  box.replaceChildren(
    ...shown.split(BETWEEN_PARAGRAPHS).map((words) => {
      const paragraph = document.createElement("p")
      paragraph.append(words || document.createElement("br"))
      return paragraph
    })
  )
}

/** How many letters there is room for, once those that are chosen are typed over. */
function roomIn(box: HTMLElement, rules: TextRules): number {
  const chosen = getSelection()!.getRangeAt(0).cloneContents()
  chosen.normalize()
  return rules.limit - textIn(box, rules).length + textIn(chosen, rules).length
}

/** The plain words of what is put in. A line break in them stands only where a paragraph may start. */
function plain(text: string, { paragraphs }: TextRules): string {
  const lines = text
    .replace(/\s+/g, (space) => (/[\r\n]/.test(space) ? "\n" : " "))
    .replace(/^\n|\n$/g, "")
  return paragraphs ? lines : lines.replaceAll("\n", " ")
}

/** As much of plain words as there is room for. No letter is cut in two, nor an emoji. */
function fitting(words: string, room: number): string {
  let fits = ""
  let length = 0
  for (const { segment } of new Intl.Segmenter().segment(words)) {
    length += segment === "\n" ? BETWEEN_PARAGRAPHS.length : segment.length
    if (length > room) break
    fits += segment
  }
  return fits.replace(/\n$/, "")
}

/** Puts plain words in at the caret, or over what is chosen. */
function putIn(words: string) {
  for (const [at, line] of words.split("\n").entries()) {
    if (at > 0) document.execCommand("insertParagraph")
    if (line) document.execCommand("insertText", false, line)
  }
}

/**
 * Holds what is about to go in a box to its rules. It runs at the box's `beforeinput`: a letter that
 * keeps to them is the browser's to put in, and anything else is refused, or put in from here.
 */
export function holdTo(event: InputEvent, rules: TextRules) {
  const box = event.currentTarget as HTMLElement
  const { inputType } = event
  // A composition can't be refused. cutToLimit takes back what it put in too much.
  if (inputType.startsWith("history") || inputType === "insertCompositionText") return
  if (inputType.startsWith("delete")) {
    // The last paragraph stays, or what is typed next would stand in none.
    if (rules.paragraphs && box.childNodes.length === 1 && !box.textContent) event.preventDefault()
    return
  }
  const room = roomIn(box, rules)
  if (inputType === "insertParagraph" || inputType === "insertLineBreak") {
    const starts = rules.paragraphs && room >= BETWEEN_PARAGRAPHS.length
    if (starts && inputType === "insertParagraph") return
    event.preventDefault()
    if (starts) document.execCommand("insertParagraph")
    return
  }
  // A paste holds its words in one of the two, by whether the box takes plain text alone.
  const text = event.dataTransfer?.getData("text/plain") ?? event.data ?? ""
  const words = fitting(plain(text, rules), room)
  // Safari puts a composition in whole, once it is done.
  const typed = inputType === "insertText" || inputType === "insertFromComposition"
  if (typed && words === text) return
  event.preventDefault()
  putIn(words)
}

/**
 * Whether a box has room for all the words that are dropped on it. The browser takes words out of the
 * place they are dragged from before holdTo hears of them, so what didn't fit would be lost. Words that
 * move inside their own box, where they are still the chosen ones, take no more room.
 */
export function hasRoomFor(dropped: string, box: HTMLElement, rules: TextRules): boolean {
  const { anchorNode, isCollapsed } = getSelection()!
  if (!isCollapsed && box.contains(anchorNode)) return true
  const words = plain(dropped, rules)
  return fitting(words, rules.limit - textIn(box, rules).length) === words
}

/** Takes back, from the caret, what an input method wrote past a box's limit. */
export function cutToLimit(box: HTMLElement, rules: TextRules) {
  const over = () => textIn(box, rules).length - rules.limit
  for (let letters = over(); letters > 0 && over() > 0; letters--) document.execCommand("delete")
}

/**
 * Takes out of a box that is left the spaces and the empty paragraphs that the store doesn't show. A
 * space at an end is cut off, so the browser still undoes what was typed and knows where the caret
 * stood. For any other the box is drawn again.
 */
export function tidy(box: HTMLElement, rules: TextRules) {
  // The browser's window can lose the focus and give it back, with the caret where it was.
  if (document.activeElement === box) return
  for (const paragraph of rules.paragraphs ? box.children : [box]) {
    const last = paragraph.lastChild
    if (last instanceof Text) last.deleteData(last.data.trimEnd().length, last.length)
  }
  const typed = textIn(box, rules)
  if (typed !== asShown(typed, rules)) drawIn(box, typed, rules)
}

/**
 * Ends what three presses choose where their paragraph ends. The browser ends it at the start of the
 * next one, and what is typed over it would join the two.
 */
export function chooseOneParagraph() {
  const selection = getSelection()!
  const { startContainer, startOffset, endContainer, endOffset } = selection.getRangeAt(0)
  const end = endContainer instanceof Element ? endContainer : endContainer.parentElement
  const next = end?.closest("p")
  const chosen = next?.previousElementSibling
  if (endOffset > 0 || !chosen || next.contains(startContainer)) return
  selection.setBaseAndExtent(startContainer, startOffset, chosen, chosen.childNodes.length)
}
