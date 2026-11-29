import { useState } from "react"
import { flushSync } from "react-dom"

// A module that an island fetches when a shopper first reaches for it, not in the page's first
// load: the phone menu's drawer, with Base UI behind it. The trigger starts the fetch on pointer or
// focus, and waits for it on its press. When the fetch fails (a release replaced the build's files
// under an open page, or the connection dropped), the page loads afresh, which is what the router
// does when a route's own code can't be fetched.
// The module is drawn on its own before the press's update, so a drawer is first drawn closed and
// then opens. Drawn open at once, it would skip its opening's CSS transition: a transition needs a
// style to start from.
export function useOnDemand<Module>(load: () => Promise<Module>) {
  const [module, setModule] = useState<Module>()
  return {
    /** The module, once a press has fetched it. */
    module,
    /** Starts the fetch early, on pointer or focus. A failure waits for the press. */
    warm: () => void load().catch(() => undefined),
    /** Fetches the module for a press: false when the page is reloading instead. */
    fetch: async (): Promise<boolean> => {
      try {
        const loaded = await load()
        flushSync(() => setModule(loaded))
        return true
      } catch {
        window.location.reload()
        return false
      }
    },
  }
}
