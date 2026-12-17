"use client"

import type { ComponentProps } from "react"
import { useFormStatus } from "react-dom"

import { Spinner } from "@/components/ui/spinner"

type Props = Omit<ComponentProps<"button">, "type"> & {
  /**
   * The label's progressive form ("Saving"), led by the spinner while the form is on its way
   * (DESIGN.md, Buttons, Loading). Without it the label stays as it is.
   */
  waiting?: string
  /**
   * Whether the progressive form shows, for a button whose wait isn't its form's submission, such
   * as Pay while the store confirms a payment. Given, it alone decides.
   */
  busy?: boolean
  /**
   * While its form is on its way the button stays focusable, turned off by aria-disabled, so the
   * focus stays on it. Its form then ignores a press itself.
   */
  focusable?: boolean
}

// The label and its progressive form share one grid cell, the one not shown hidden, so the button
// is as wide as the wider of the two either way and keeps its width as it is pressed. A hidden
// form is out of the button's name as well as out of sight. Before the press an empty 20 px box
// holds the spinner's place, so no spinner turns unseen.
const FORM_CELL = "inline-flex items-center justify-center gap-2 [grid-area:1/1]"

/** A form's submit button that takes one press: while the form is on its way, it is turned off. */
export function SubmitButton({
  disabled,
  waiting,
  busy,
  focusable = false,
  children,
  ...button
}: Props) {
  // True from the press until the server has answered. Only a browser knows that.
  const { pending } = useFormStatus()
  const shown = busy ?? pending
  // Its classes say how it looks while turned off, as every button's do: never faded.
  return (
    <button
      type="submit"
      disabled={(pending && !focusable) || disabled}
      aria-disabled={(pending && focusable) || undefined}
      aria-busy={(waiting !== undefined && shown) || undefined}
      {...button}
    >
      {waiting === undefined ? (
        children
      ) : (
        <span className="inline-grid">
          <span className={shown ? `${FORM_CELL} invisible` : FORM_CELL}>{children}</span>
          <span className={shown ? FORM_CELL : `${FORM_CELL} invisible`}>
            {shown ? <Spinner /> : <span className="size-5 shrink-0" />}
            {waiting}
          </span>
        </span>
      )}
    </button>
  )
}
