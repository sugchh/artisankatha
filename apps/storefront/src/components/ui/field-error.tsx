import { CircleAlertIcon } from "lucide-react"
import type { ReactNode } from "react"

// A message under a field (DESIGN.md, Inputs / Fields): a 16 px rani alert at stroke 2.25, as
// error lines draw their icons, and the sentence in Small 700 rani, 8 px under the field, tied to
// it by its id through the field's aria-describedby. Its classes are written out, so a form drawn
// on the server or in an island needs no merge engine.

export function FieldError({ id, children }: Readonly<{ id: string; children: ReactNode }>) {
  return (
    <p id={id} className="mt-2 flex items-start gap-2 text-small font-bold text-rani">
      <CircleAlertIcon
        strokeWidth={2.25}
        className="mt-0.5 size-4 shrink-0"
        aria-hidden="true"
        focusable="false"
      />
      {children}
    </p>
  )
}
