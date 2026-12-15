import { useCallback, useSyncExternalStore } from "react"

/**
 * theme.css's md, 768 px: from here the bag's drawer opens from the right and Shop by type is a
 * dialog, and below it each is a sheet from the foot.
 */
export const WIDE = "(width >= 48rem)"
/** theme.css's xl, 1,440 px: from here Sort opens a menu, and below it a sheet (ADR 0059). */
export const WIDE_SCREEN = "(width >= 90rem)"

// Whether a width query matches, for an island that draws one overlay or another by the screen's
// width. The answer follows the window as it resizes or turns. It is null in the server's HTML and
// while the page hydrates, where there is no window to ask, and true or false after that.
export function useMediaQuery(query: string): boolean | null {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const list = window.matchMedia(query)
      list.addEventListener("change", onChange)
      return () => list.removeEventListener("change", onChange)
    },
    [query]
  )
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => null
  )
}
