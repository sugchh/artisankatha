"use client"
// Three small islands that every page loads: the header's pinned row, the loader's way to the top and
// the search form. They share a file because each one's own would cost every page 0.5 to 0.9 KB more.

import { useRouter } from "next/navigation"
import { useEffect, useLayoutEffect, useRef, useState, useTransition, type ReactNode } from "react"

import { followScroll } from "@/lib/scroll-way"

// The header's top row, pinned to the top of the screen under the checkout's hold bar (ADR 0158).
// A page scrolled down slides it out of view once the header's end has left the screen, and a page
// scrolled up brings it back alone. The checkout's row always stays. Safari and Firefox can't answer
// in CSS which way the page scrolled, so there this island follows the scroll and marks the row.
// Chrome and Edge need no script for it (theme.css's header-away).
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
 */
export function StartAtTop() {
  useLayoutEffect(() => {
    // In braces, so nothing is returned: Chrome's scrollTo answers with a promise, whatever its type
    // says, and React would call it as the effect's clean-up.
    window.scrollTo({ top: 0, behavior: "instant" })
  }, [])
  return null
}

/**
 * The form around each search field (ADR 0165). It is a plain GET form until the page's scripts run,
 * and from then on a search changes the page in place, as Sort and the filters do.
 *
 * While its search waits the form marks itself, and on the search page SearchLoader shows by the mark
 * (page-loader.tsx). From any other page the page's loader comes with the search page's shell, which
 * typing fetches ahead, so it stands at once. A focus can come before the scripts run, and be missed.
 */
export function SearchForm({
  action,
  className,
  children,
}: Readonly<{ action: string; className?: string; children: ReactNode }>) {
  const router = useRouter()
  const [searching, search] = useTransition()
  return (
    <form
      action={action}
      className={className}
      data-searching={searching || undefined}
      onInput={() => router.prefetch(action)}
      onSubmit={(event) => {
        const main = document.querySelector("main")!
        // An error, or a page of results that doesn't exist, takes the search page's place at its own
        // address. Next.js keeps it there until the path changes, so the form loads the results.
        const searchPage = main.querySelector("[data-search-loader]:not([style*=none])")
        if (location.pathname === action && !searchPage) return
        event.preventDefault()
        const form = event.currentTarget
        const term = String(new FormData(form).get("q"))
        // A search empties its field, so a second press of Search while it waits has no word to send.
        if (searching && !term) return
        const query = String(new URLSearchParams({ q: term }))
        search(() => router.push(`${action}?${query}`))
        form.reset()
        // Where "Skip to content" leads: the results come in here, and a phone's keyboard closes.
        main.focus({ preventScroll: true })
        // Next.js opens a page at its top once it is ready, but leaves the scroll as it is in two
        // cases: the start of the page left is still on the screen, or the search is the one its
        // address holds already, however that is spelt ("%20" or "+").
        if (
          main.getBoundingClientRect().top >= 0 ||
          String(new URLSearchParams(location.search)) === query
        )
          window.scrollTo({ top: 0, behavior: "instant" })
      }}
    >
      {children}
    </form>
  )
}
