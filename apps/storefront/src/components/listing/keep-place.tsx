"use client"
// Back between two states of one listing returns to the place the shopper left (ADR 0179).

import { useLayoutEffect } from "react"

/** The address's search, however it is spelt ("%20" or "+"). */
const search = () => String(new URLSearchParams(location.search))

/**
 * On Back the browser goes to the place at once, and React draws the old results a moment later. So
 * the place was sought in the results being left, and a shorter list ended before it. From the press
 * until the old results are drawn, this gives the page more room than any place needs.
 *
 * Give it a new key for each draw of its listing: its leaving is what says that the old results came.
 * The address can't say so, since it changes before them.
 */
export function KeepPlace() {
  useLayoutEffect(() => {
    const drawn = search()
    const makeRoom = (needed: boolean) => {
      document.body.style.minHeight = needed ? "100000px" : ""
    }
    // A press that ends on these same results, such as Forward straight after Back, draws nothing.
    const onBack = () => makeRoom(search() !== drawn)
    // In the capture phase, before Next.js's own listener: React can draw as soon as that one ends.
    window.addEventListener("popstate", onBack, true)
    return () => {
      window.removeEventListener("popstate", onBack, true)
      // React takes this list out before it puts the next one in. A page measured in between, as a
      // phone's search screen is, would be short again. So the room goes once both are done.
      queueMicrotask(() => makeRoom(false))
    }
  }, [])
  return null
}
