import { useEffect, useReducer, useRef } from "react"

import { nearestSlide, nextTrack, OPENED } from "@/lib/slide-track"

// Safari before 26.2 sends no scrollend. A pause this long in the row's scroll events stands in.
const REST_WAIT = 100

/**
 * A row of photographs that the browser scrolls and snaps, and the record of where it stands: the
 * gallery's row and the lightbox's. It feeds the row's events to `nextTrack` and scrolls the row
 * to a photograph for a press. Spread `row` on the scrolling element.
 */
export function useSlideTrack(count: number) {
  const ref = useRef<HTMLElement>(null)
  const frame = useRef(0)
  const wait = useRef<ReturnType<typeof setTimeout>>(undefined)
  const [track, dispatch] = useReducer(nextTrack, OPENED)

  const nearest = () => {
    const node = ref.current
    return node ? nearestSlide(node.scrollLeft, node.clientWidth, count) : 0
  }
  const rest = () => dispatch({ type: "rest", nearest: nearest() })
  const handBack = () => dispatch({ type: "handBack" })

  // A shopper may swipe before the script runs. The record starts where the row stands.
  useEffect(() => {
    const node = ref.current
    if (!node) return
    dispatch({ type: "scroll", nearest: nearestSlide(node.scrollLeft, node.clientWidth, count) })
  }, [count])

  /** Scrolls the row to a photograph: smoothly, or at once under reduced motion. */
  const show = (slide: number) => {
    const node = ref.current
    if (!node) return
    dispatch({ type: "press", slide })
    const left = slide * node.clientWidth
    const there = Math.abs(node.scrollLeft - left) < 1
    // Any scroll stops one still on its way, so a press always wins. A scroll that moves nothing
    // sends no scrollend, so the press comes to rest at once.
    node.scrollTo(there ? { left, behavior: "instant" } : { left })
    if (there) rest()
  }

  const onScroll = () => {
    if (!("onscrollend" in window)) {
      clearTimeout(wait.current)
      wait.current = setTimeout(rest, REST_WAIT)
    }
    // One look a frame, and none while a press scrolls the row: it marked its photograph already.
    if (track.target !== null || frame.current !== 0) return
    frame.current = requestAnimationFrame(() => {
      frame.current = 0
      dispatch({ type: "scroll", nearest: nearest() })
    })
  }

  return {
    track,
    show,
    /** The row's ref and events. A touch, a wheel or a key hands the row back to the shopper. */
    row: {
      ref,
      onScroll,
      onScrollEnd: rest,
      onPointerDown: handBack,
      onWheel: handBack,
      onKeyDown: handBack,
    },
  }
}
