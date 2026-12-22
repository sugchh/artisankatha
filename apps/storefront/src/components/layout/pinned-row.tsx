"use client"
// Safari and Firefox can't answer in CSS which way the page scrolled, so there this island follows
// the scroll and marks the row. Chrome and Edge need no script for it (theme.css's header-away).

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react"

import { followScroll } from "@/lib/scroll-way"

// The header's top row, pinned to the top of the screen under the checkout's hold bar (ADR 0158).
// A page scrolled down slides it out of view once the header's end has left the screen, and a page
// scrolled up brings it back alone. The checkout's row always stays.
//
// The row sticks inside a taller box, the pin, whose foot lies over the page: it draws nothing and
// lets every press through, and its margin gives the foot's room back to the page. The pin itself
// sticks once the header's length has scrolled by, and that is what a row on its way out asks
// (`scroll-state(stuck: top)`). `--header-foot` is that length less the announcement bar, which the
// pin starts under: the row's, and from 768 px the navigation's, 69 px, or 61 px from 1,024 px.
//
// Where the root keeps the row no room (theme.css's --header-row-height), as with the text enlarged
// on a phone, both tops are far above the screen, so the header scrolls away with the page.
const PIN =
  "pointer-events-none sticky top-[calc(var(--header-top)-var(--header-foot))] z-20 mb-[calc(var(--header-foot)*-1)] [container:header/scroll-state] [--header-foot:var(--header-row-height)] [--header-top:calc(var(--hold-bar-height)+min(0px,(var(--header-row-height)-1px)*99999))] after:block after:h-(--header-foot) md:[--header-foot:calc(var(--header-row-height)+--spacing(17)+1px)] lg:[--header-foot:calc(var(--header-row-height)+--spacing(15)+1px)]"
// It slides over 200 ms, and under reduced motion it fades where it stands. Out of view it still
// takes the keyboard's focus, which brings it back.
const ROW =
  "pointer-events-auto sticky top-(--header-top) border-b-1 border-jute bg-cotton transition-[translate,opacity] duration-200 ease-out header-away:pointer-events-none header-away:ease-in motion-safe:header-away:-translate-y-full motion-reduce:header-away:opacity-0"

/** Whether the pin has reached the place it sticks at, so the header's end has left the screen. */
function isStuck(pin: HTMLElement): boolean {
  return pin.getBoundingClientRect().top <= parseFloat(getComputedStyle(pin).top) + 0.5
}

export function PinnedRow({ children }: Readonly<{ children: ReactNode }>) {
  const pin = useRef<HTMLDivElement>(null)
  const [away, setAway] = useState(false)
  useEffect(() => {
    if (CSS.supports("container-type", "scroll-state")) return
    const follow = followScroll(window.scrollY)
    const onScroll = () => {
      const { scrollHeight, clientHeight } = document.documentElement
      const way = follow(window.scrollY, scrollHeight - clientHeight)
      if (way && pin.current) setAway(way === "down" && isStuck(pin.current))
    }
    window.addEventListener("scroll", onScroll, { passive: true })
    return () => window.removeEventListener("scroll", onScroll)
  }, [])
  return (
    <div ref={pin} data-away={away || undefined} className={PIN}>
      <div className={ROW}>{children}</div>
    </div>
  )
}

/**
 * Brings the window to the top as the loader takes a page's place (page-loader.tsx, ADR 0159).
 * Next.js does so only once the next page is ready, so after a press from far down a listing the
 * loader stood above the screen. A first visit's loader is the server's HTML, where no effect runs,
 * so a link to a part of a page still lands on it.
 *
 * It's here because every page loads this file. In a file of its own its 275 bytes cost each page
 * 728, headers included.
 */
export function StartAtTop() {
  useLayoutEffect(() => {
    // In braces, so nothing is returned: Chrome's scrollTo answers with a promise, whatever its type
    // says, and React would call it as the effect's clean-up.
    window.scrollTo({ top: 0, behavior: "instant" })
  }, [])
  return null
}
