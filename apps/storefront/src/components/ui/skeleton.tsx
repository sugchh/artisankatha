import type { ComponentProps, ReactNode } from "react"

import { cn } from "@/lib/utils"

// shadcn's Skeleton, rewired to DESIGN.md's skeleton: a still khadi block in the shape and corner
// of what is coming, with no pulse or shimmer. The box around a group of skeletons carries
// aria-busy="true" and a hidden "Loading" line. Forced colours paint every background the page's
// own colour, so there a block keeps the system's GrayText and stays seen.
export function Skeleton({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      className={cn(
        "bg-khadi forced-colors:bg-[GrayText] forced-colors:forced-color-adjust-none",
        className
      )}
      {...props}
    />
  )
}

/**
 * A bar in the line box of the text that replaces it: the type role sets the line's height, and
 * the bar sits in the middle of it at the height of the letters, so the text lands where the bar
 * was and nothing moves.
 */
export function SkeletonLine({
  text,
  width,
  height = "h-[0.6em]",
  className,
}: {
  /** The type role of the text to come: text-h1, text-body and so on. */
  text: string
  /** The bar's width classes. */
  width: string
  /** The bar's height, in em of the role: the display and h1 roles take a taller bar. */
  height?: string
  className?: string
}) {
  return (
    <div className={cn("flex h-lh items-center", text, className)}>
      <Skeleton className={cn("max-w-full rounded-pill", height, width)} />
    </div>
  )
}

/**
 * A field to come (DESIGN.md, Inputs): its label's bar in Small over the 52 px box at the 8 px
 * corner. `children` stand under the box: the bars of its help.
 */
export function SkeletonField({
  width = "w-full",
  className,
  children,
}: {
  /** The box's width classes: the PIN code's is narrower than its row. */
  width?: string
  className?: string
  children?: ReactNode
}) {
  return (
    <div className={className}>
      <SkeletonLine text="text-small" width="w-28" />
      <Skeleton className={cn("mt-2 h-13 rounded-sm", width)} />
      {children}
    </div>
  )
}
