import type { ReactNode } from "react"

/** Text that breaks before its last "@" first, when it must break: an email address. */
export function breakBeforeAt(text: string): ReactNode {
  const at = text.lastIndexOf("@")
  if (at <= 0) return text
  return (
    <>
      {text.slice(0, at)}
      <wbr />
      {text.slice(at)}
    </>
  )
}
