import { describe, expect, it } from "vitest"

import { anchoredScroll, clampZoom, doubleTapZoom, stepZoom, wholeInside } from "./zoom"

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

// The store's own: a zoom starts from the photograph as drawn, not from its img's box (ADR 0182).
describe("a photograph whole inside its box", () => {
  const box = { left: 152, top: 0, width: 1136, height: 900 }

  it("takes the box's width when its shape is the wider, at the middle of the height", () => {
    expect(wholeInside(box, 1136 / 568)).toEqual({ left: 152, top: 166, width: 1136, height: 568 })
  })

  it("takes the box's height when its shape is the taller, at the middle of the width", () => {
    expect(wholeInside(box, 2 / 3)).toEqual({ left: 420, top: 0, width: 600, height: 900 })
  })

  it("fills a box of its own shape, as a zoomed photograph does", () => {
    const own = { left: -400, top: -60, width: 1600, height: 1200 }
    expect(wholeInside(own, 4 / 3)).toEqual(own)
  })
})
