import type { MouseEvent } from "react"

/**
 * The press of an overlay that holds links: one on a link closes the overlay as the router moves.
 * Next.js keeps a page the shopper left in the document, hidden (ADR 0048), so an overlay still open
 * there would hold the focus and cover the next page.
 */
export function closeOnLink(onOpenChange: (open: boolean) => void) {
  return (event: MouseEvent<HTMLElement>) => {
    if (event.target instanceof Element && event.target.closest("a")) onOpenChange(false)
  }
}
