import { describe, expect, it } from "vitest"

import { anchoredScroll, clampZoom, doubleTapZoom, stepZoom } from "./zoom"

// The lightbox's zoom (05 §7.12): whole size to four times, by the desktop's
// Zoom in and Zoom out, a pinch, or a double tap, with the point under the
// fingers or the pointer kept still.
describe("the lightbox's zoom", () => {
  it("holds a pinch between whole size and four times", () => {
    expect(clampZoom(0.4)).toBe(1)
    expect(clampZoom(2.5)).toBe(2.5)
    expect(clampZoom(7)).toBe(4)
  })

  it("steps Zoom in and Zoom out to the next whole level, and stops at either end", () => {
    expect(stepZoom(1, 1)).toBe(2)
    expect(stepZoom(2.4, 1)).toBe(3)
    expect(stepZoom(4, 1)).toBe(4)
    expect(stepZoom(2.4, -1)).toBe(2)
    expect(stepZoom(2, -1)).toBe(1)
    expect(stepZoom(1, -1)).toBe(1)
  })

  it("zooms a double tap in to twice, and a second back to whole size", () => {
    expect(doubleTapZoom(1)).toBe(2)
    expect(doubleTapZoom(2)).toBe(1)
    expect(doubleTapZoom(3.5)).toBe(1)
  })

  it("scrolls so the point under the anchor stays where it was", () => {
    // 100px in from the left edge at whole size: the photograph's 100th pixel,
    // its 200th at twice, so the scroller moves 100px to keep it there.
    expect(anchoredScroll(0, 100, 1, 2)).toBe(100)
    expect(anchoredScroll(300, 200, 2, 4)).toBe(800)
    expect(anchoredScroll(800, 200, 4, 2)).toBe(300)
    expect(anchoredScroll(100, 100, 2, 1)).toBe(0)
  })
})
