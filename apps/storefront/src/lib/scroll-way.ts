/**
 * Follows a page's scroll, for a browser that can't answer in CSS which way the page went
 * (shell-islands.tsx). Each call takes where the page is now and the furthest it scrolls, and says
 * which way it went since the last call, or null when it stands still. A position past either end,
 * which Safari reports while the page bounces, counts as that end, so the bounce back is no scroll.
 */
export function followScroll(start: number) {
  let last = start
  return (now: number, furthest: number): "down" | "up" | null => {
    const settled = Math.max(0, Math.min(now, furthest))
    const way = settled === last ? null : settled > last ? "down" : "up"
    last = settled
    return way
  }
}
