"use client"

import type { MouseEvent, ReactNode } from "react"

/**
 * Help's questions. One is open at a time, so opening a question closes any open one above it, and
 * everything under that one moves up: the question just pressed would leave the finger, and with a
 * long answer above it the screen. So before a closed question opens the list notes where its top
 * is, and on the next frame, before the browser paints, scrolls back by however far it moved.
 */
export function QuestionList({ className, children }: { className: string; children: ReactNode }) {
  function keepInPlace(event: MouseEvent<HTMLDivElement>) {
    const summary = (event.target as Element).closest("summary")
    const question = summary?.parentElement
    if (!summary || !(question instanceof HTMLDetailsElement) || question.open) return
    const top = summary.getBoundingClientRect().top
    requestAnimationFrame(() => {
      const moved = summary.getBoundingClientRect().top - top
      if (moved !== 0) window.scrollBy({ top: moved, behavior: "instant" })
    })
  }
  return (
    <div className={className} onClick={keepInPlace}>
      {children}
    </div>
  )
}
