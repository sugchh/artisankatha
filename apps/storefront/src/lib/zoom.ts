// The lightbox's zoom (05 §7.12): from the photograph whole to four times
// its size, by Zoom in and Zoom out on a wide screen, a pinch, or a double
// tap. The viewer draws the photograph at the level times its whole size,
// inside a scroller, so panning stays the scroller's own scrolling.
const ZOOM_MIN = 1
const ZOOM_MAX = 4

/** A pinch's level, held between whole size and four times. */
export function clampZoom(level: number): number {
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, level))
}

/**
 * Zoom in or Zoom out: the next whole level that way, stopping at either end,
 * where the level comes back unchanged and its button is disabled.
 */
export function stepZoom(level: number, direction: 1 | -1): number {
  return clampZoom(direction === 1 ? Math.floor(level) + 1 : Math.ceil(level) - 1)
}

/** A double tap zooms whole size to twice, and anything closer back to whole. */
export function doubleTapZoom(level: number): number {
  return level > ZOOM_MIN ? ZOOM_MIN : 2
}

/**
 * The scroll, along one axis, that keeps the point under the anchor (the
 * fingers' midpoint, the double tap, or the scroller's centre for a button)
 * where it was while the level changes from `from` to `to`. The anchor is
 * measured from the scroller's edge; the browser clamps the result.
 */
export function anchoredScroll(scroll: number, anchor: number, from: number, to: number): number {
  return ((scroll + anchor) * to) / from - anchor
}

/** A box on the screen, in CSS pixels. */
type Box = Readonly<{ left: number; top: number; width: number; height: number }>

/**
 * Where a photograph is drawn when it is whole inside a box, as `object-fit: contain` draws it: as
 * large as the box holds its shape, its width over its height, at the box's middle.
 */
export function wholeInside(box: Box, shape: number): Box {
  const width = Math.min(box.width, box.height * shape)
  const height = width / shape
  return {
    left: box.left + (box.width - width) / 2,
    top: box.top + (box.height - height) / 2,
    width,
    height,
  }
}
