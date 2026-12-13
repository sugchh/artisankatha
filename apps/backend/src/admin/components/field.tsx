import { Hint, Label } from "@medusajs/ui"
import type { ReactNode } from "react"

// One labelled field of an Admin form, with what goes under it: the field's error once the form
// has been checked, else its hint. The control is the field's to render, with the ARIA props that
// tie it to what is under it. What goes under it is Medusa's Hint, as under Admin's own fields, so
// an error carries Admin's error mark beside its words. The facts form uses it first (ADR 0113).

/** The ARIA props a field's control takes, tying it to what is under it. */
export type FieldAria = Readonly<{ "aria-describedby"?: string; "aria-invalid": boolean }>

export function Field({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string
  label: string
  hint?: string
  error?: string | undefined
  children: (aria: FieldAria) => ReactNode
}) {
  const under = error ? `${id}-error` : hint ? `${id}-hint` : undefined
  return (
    <div className="flex flex-col gap-y-2">
      <Label htmlFor={id} size="small" weight="plus">
        {label}
      </Label>
      {children({
        ...(under ? { "aria-describedby": under } : {}),
        "aria-invalid": error !== undefined,
      })}
      {error ? (
        <Hint id={under} variant="error">
          {error}
        </Hint>
      ) : hint ? (
        <Hint id={under}>{hint}</Hint>
      ) : null}
    </div>
  )
}
