import { CheckIcon } from "lucide-react"
import type { ComponentProps, ReactNode } from "react"

// The store's checkbox and radio (DESIGN.md, Checkbox and radio), as native inputs: a choice
// submits with its form, so it needs no script, and a screen reader hears a real checkbox or radio.
// Each is a 22 px box that draws its own state over `appearance: none`:
// - Off: cotton inside a sutli edge. Disabled, or a radio that says it isn't offered
//   (aria-disabled), still focusable so its reason is heard: khadi inside the same edge.
// - A checked checkbox fills haldi inside a kajal edge, with a 16 px kajal check.
// - A chosen radio has a 2 px kajal edge round a 10 px kajal dot.
// The mark sits in a sibling that the input's own state shows (`peer-checked`), so the server draws
// it and nothing waits for a script. The focus ring is the global one, and follows the box's shape.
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
        className="pointer-events-none invisible absolute inset-0 m-auto text-kajal peer-checked:visible"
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
        className={`pointer-events-none invisible absolute inset-0 m-auto ${radioMark.dot} peer-checked:visible`}
      />
    </span>
  )
}

/**
 * A card that is the label of its radio, so the whole card chooses it: a way to pay, or an address
 * at the checkout. The chosen card's edge is a 2 px kajal line. A choice not offered sits on khadi,
 * as cash on delivery does before the PIN code is answered, which says so with aria-disabled and
 * stays focusable, so its reason is read.
 */
function ChoiceCard({ children, ...radio }: ChoiceProps & Readonly<{ children: ReactNode }>) {
  return (
    <label className="flex cursor-pointer gap-4 rounded-md border border-jute p-5 has-checked:border-kajal has-checked:outline-2 has-checked:-outline-offset-2 has-checked:outline-kajal has-disabled:cursor-default has-disabled:bg-khadi has-[[aria-disabled=true]]:cursor-default has-[[aria-disabled=true]]:bg-khadi">
      {/* The 22 px radio sits on the first line of the words beside it. */}
      <span className="pt-px">
        <Radio {...radio} />
      </span>
      {children}
    </label>
  )
}

export { Checkbox, ChoiceCard, Radio, radioMark }
