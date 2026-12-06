import { useSyncExternalStore } from "react"

// Whether the page has hydrated: false in the server's HTML and while the
// page hydrates, true from then on, with no effect and no second render
// beyond React's own. An island that swaps the server's no-script markup for
// its scripted form reads it (the filter island), and so does a form that
// guards its action only once it can run in the browser (action-state.ts).
/** A store that never changes, for `useSyncExternalStore` reads that differ only between the server and the browser. */
export const subscribeNever = () => () => {}

export function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribeNever,
    () => true,
    () => false
  )
}
