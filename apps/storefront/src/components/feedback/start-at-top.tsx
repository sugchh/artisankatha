"use client"

import { useLayoutEffect } from "react"

/**
 * Brings the window to the top as the loader takes a page's place. Next.js does so only once the next
 * page is ready, so after a press from far down a listing the loader stood above the screen. A first
 * visit's loader is the server's HTML, where no effect runs, so a link to a part of a page still
 * lands on it.
 */
export function StartAtTop() {
  useLayoutEffect(() => {
    // In braces, so nothing is returned: Chrome's scrollTo answers with a promise, whatever its type
    // says, and React would call it as the effect's clean-up.
    window.scrollTo({ top: 0, behavior: "instant" })
  }, [])
  return null
}
