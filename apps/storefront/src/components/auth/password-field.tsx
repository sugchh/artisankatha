"use client"

import { EyeIcon, EyeOffIcon } from "lucide-react"
import { useEffect, useRef, useState } from "react"

import { buttonVariants } from "@/components/ui/button-variants"
import { inputStyles } from "@/components/ui/input-styles"

// A password field of Sign in, Register and Reset (ADR 0132): the store's field, with a 44 px Show
// password button inside its right edge. Its aria-pressed says whether the password shows, its name
// stays the same either way, and its eye is crossed out while it shows. The server draws the field
// hidden, so without a script the field still works, only without the button's use. Paste is
// allowed. The form around it posts to a Server Function; this island holds only the field's type, and
// empties the field as its page is left, since Next keeps what a page's fields hold and a password never
// comes back (ADR 0095).

type Props = Readonly<{
  id: string
  /** A new password (Register's and Reset's) or the current one (Sign in's). */
  autoComplete: "new-password" | "current-password"
  /** A new password's shortest length, which the browser checks before the form posts. */
  minLength?: number
  maxLength: number
  describedBy: string | undefined
  invalid: boolean
  /** Takes the focus as the page comes back: the refused field of a form drawn on the server. */
  autoFocus?: boolean
}>

export function PasswordField({
  id,
  autoComplete,
  minLength,
  maxLength,
  describedBy,
  invalid,
  autoFocus,
}: Props) {
  const [shown, setShown] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const password = field.current
    return () => {
      if (password) password.value = ""
    }
  }, [])
  return (
    <span className="relative mt-2 block">
      <input
        ref={field}
        id={id}
        name="password"
        type={shown ? "text" : "password"}
        autoComplete={autoComplete}
        required
        minLength={minLength}
        maxLength={maxLength}
        autoFocus={autoFocus}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        className={`${inputStyles} pr-14`}
      />
      <button
        type="button"
        aria-label="Show password"
        aria-pressed={shown}
        onClick={() => setShown((value) => !value)}
        className={`${buttonVariants({ variant: "plain", size: "icon" })} absolute top-1 right-1`}
      >
        {shown ? (
          <EyeOffIcon aria-hidden="true" focusable="false" />
        ) : (
          <EyeIcon aria-hidden="true" focusable="false" />
        )}
      </button>
    </span>
  )
}
