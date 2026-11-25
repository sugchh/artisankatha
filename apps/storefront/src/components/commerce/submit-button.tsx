"use client"

import type { ReactNode } from "react"
import { useFormStatus } from "react-dom"

type Props = Readonly<{ children: ReactNode; className: string }>

/** A form's submit button that takes one press: while the form is on its way, it is disabled. */
export function SubmitButton({ children, className }: Props) {
  // True from the press until the server has answered. Only a browser knows that.
  const { pending } = useFormStatus()
  return (
    <button type="submit" disabled={pending} className={`${className} disabled:opacity-60`}>
      {children}
    </button>
  )
}
