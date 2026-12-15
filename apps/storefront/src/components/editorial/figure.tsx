import type { ReactNode } from "react"

/**
 * A photograph's figure: the photograph, and under it, never on it, the one caption it may carry.
 * A credit is that caption only when its licence asks for it (`creditCaption` in lib/copy.ts).
 */
export function Figure({
  children,
  caption,
  className,
}: {
  children: ReactNode
  caption: string | null
  className?: string
}) {
  return (
    <figure className={className}>
      {children}
      {caption ? (
        <figcaption className="mt-2 max-w-measure text-small text-dust">{caption}</figcaption>
      ) : null}
    </figure>
  )
}
