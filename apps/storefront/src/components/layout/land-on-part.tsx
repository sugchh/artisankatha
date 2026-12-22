"use client"

import { useEffect } from "react"

/**
 * Brings a page opened at one of its parts, such as /help#wheres-my-order, to that part. The browser
 * looks for the part only until the page has loaded, and React can show the page in place of its
 * loader (ADR 0159) a moment after that. A page with parts to link to draws this beside them, so it
 * runs once they are on the page, and leaves a page the shopper has scrolled where it is.
 */
export function LandOnPart() {
  useEffect(() => {
    if (window.scrollY === 0) document.getElementById(location.hash.slice(1))?.scrollIntoView()
  }, [])
  return null
}
