import { CheckIcon } from "lucide-react"
import type { ComponentProps, ReactNode } from "react"

// The store's checkbox and radio (DESIGN.md, Checkbox and radio), as native inputs: a choice
// submits with its form, so it needs no script, and a screen reader hears a real checkbox or radio.
// Each is a 22 px box that draws its own state over `appearance: none`:
// - Off: cotton inside a sutli edge. Disabled, or a radio that says it isn't offered
//   (aria-disabled), still focusable so its reason is heard: khadi inside the same edge.
// - A checked checkbox fills haldi inside a kajal edge, with a 16 px kajal check.
// - A chosen radio has a 2 px kajal edge round a 10 px kajal dot.
// The mark sits in a sibling that the input's own state hides (`peer-not-checked`), so the server
// draws it and nothing waits for a script. Never show it with `visible`, which shows through a page
// that the search's loader covers (page-loader.tsx). The focus ring is the global one, and follows
// the box's shape.
// Neither takes a className: a choice looks one way everywhere.
type ChoiceProps = Omit<ComponentProps<"input">, "type" | "className">

function Checkbox(props: ChoiceProps) {
  return (
    <span data-slot="checkbox" className="relative inline-flex size-5.5 shrink-0">
      <input
        type="checkbox"
        className="peer size-5.5 appearance-none rounded-sm border border-sutli bg-cotton transition-[color,background-color,border-color] checked:border-kajal checked:bg-haldi disabled:bg-khadi"
        {...props}
      />
      <CheckIcon
        size={16}
        aria-hidden="true"
        focusable="false"
        className="pointer-events-none absolute inset-0 m-auto text-kajal peer-not-checked:invisible"
      />
    </span>
  )
}

/**
 * The radio's mark, for a row that shows which choice is its own without a native radio: the ring
 * and the dot. The dot is a box of no size inside an edge of 0.3125rem, so it is 10 px across and
 * grows with the text, as the ring does. In forced colours a browser ignores a page's own colours:
 * a fill goes back to none, and an edge takes the text's colour. So a dot made of an edge shows.
 */
const radioMark = {
  ring: "size-5.5 rounded-pill border border-sutli bg-cotton",
  dot: "size-0 rounded-pill border-[0.3125rem] border-kajal",
} as const

function Radio(props: ChoiceProps) {
  return (
    <span data-slot="radio" className="relative inline-flex size-5.5 shrink-0">
      <input
        type="radio"
        className={`peer ${radioMark.ring} appearance-none transition-[color,background-color,border-color] checked:border-2 checked:border-kajal disabled:bg-khadi aria-disabled:bg-khadi`}
        {...props}
      />
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 m-auto ${radioMark.dot} peer-not-checked:invisible`}
      />
    </span>
  )
}

// A choice card's edge: jute, the chosen one's a 2 px kajal line drawn over it, and khadi for a
// choice not offered. Its row is the radio's label, the radio beside its words.
const CARD_EDGE =
  "rounded-md border border-jute has-checked:border-kajal has-checked:outline-2 has-checked:-outline-offset-2 has-checked:outline-kajal has-disabled:bg-khadi has-[[aria-disabled=true]]:bg-khadi"
const CARD_ROW =
  "flex cursor-pointer gap-4 p-5 has-disabled:cursor-default has-[[aria-disabled=true]]:cursor-default"

/**
 * A card that is the label of its radio, so the whole card chooses it: a way to pay, or an address
 * at the checkout. The chosen card's edge is a 2 px kajal line. A choice not offered sits on khadi,
 * as cash on delivery does before the PIN code is answered, which says so with aria-disabled and
 * stays focusable, so its reason is read. What goes `below` the words stays inside the card, under
 * the words and out of the label, so a press on it chooses nothing: cash on delivery's security
 * check, whose frame a label may not hold (ADR 0135).
 */
function ChoiceCard({
  children,
  below,
  ...radio
}: ChoiceProps & Readonly<{ children: ReactNode; below?: ReactNode }>) {
  const row = (
    <>
      {/* The 22 px radio sits on the first line of the words beside it. */}
      <span className="pt-px">
        <Radio {...radio} />
      </span>
      {children}
    </>
  )
  if (!below) return <label className={`${CARD_ROW} ${CARD_EDGE}`}>{row}</label>
  return (
    <div className={CARD_EDGE}>
      <label className={CARD_ROW}>{row}</label>
      {/* Its first box stands for the radio's column, so what is below lines up with the words. */}
      <div className="-mt-1 flex gap-4 px-5 pb-5 before:w-5.5 before:shrink-0">
        <div className="min-w-0 grow">{below}</div>
      </div>
    </div>
  )
}

export { Checkbox, ChoiceCard, Radio, radioMark }
