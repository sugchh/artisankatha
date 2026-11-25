"use client"

import type { ComponentProps } from "react"
import { useFormStatus } from "react-dom"

type Props = Omit<ComponentProps<"button">, "type">

/** A form's submit button that takes one press: while the form is on its way, it is disabled. */
export function SubmitButton({ className, disabled, ...button }: Props) {
  // True from the press until the server has answered. Only a browser knows that.
  const { pending } = useFormStatus()
  return (
    <button
      type="submit"
      disabled={pending || disabled}
      className={`${className ?? ""} disabled:opacity-60`}
      {...button}
    />
  )
}
