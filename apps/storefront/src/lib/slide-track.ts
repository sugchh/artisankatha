// Where a gallery's row of photographs stands, worked out from what happens to it. The browser
// scrolls and snaps the row under a swipe, the scrollbar or the arrow keys, and a dot or a
// thumbnail scrolls it to one photograph. This keeps the record, with no DOM: the hook that
// feeds it the row's events is lib/use-slide-track.ts (ADR 0068, ADR 0069).

/** Where the row stands. */
export type TrackState = Readonly<{
  /** The photograph the dots and the thumbnails mark. */
  shown: number
  /** The photograph a press is scrolling the row to, until the row lands on it. */
  target: number | null
  /** The photograph the row last came to rest on, or null while it rests where the page opened. */
  rested: number | null
}>

/** What happens to the row: a press, a frame of scrolling, a rest, or the shopper's own hand. */
export type TrackEvent =
  | Readonly<{ type: "press"; slide: number }>
  | Readonly<{ type: "scroll"; nearest: number }>
  | Readonly<{ type: "rest"; nearest: number }>
  | Readonly<{ type: "handBack" }>

/** The row as the page opens: on the first photograph, with nothing said. */
export const OPENED: TrackState = { shown: 0, target: null, rested: null }

/** What a dot, a thumbnail or a status calls a photograph: its place, as in "Photo 2 of 3". */
export const photoName = (index: number, count: number) => `Photo ${index + 1} of ${count}`

/** The photograph nearest the row's scroll position, for slides as wide as the row. */
export function nearestSlide(scrollLeft: number, width: number, count: number): number {
  if (width <= 0) return 0
  return Math.min(count - 1, Math.max(0, Math.round(scrollLeft / width)))
}

/** The row after one more event. The same record comes back when nothing changes. */
export function nextTrack(state: TrackState, event: TrackEvent): TrackState {
  switch (event.type) {
    case "press":
      // The dot or the thumbnail is marked at once, before the row has moved.
      return { ...state, shown: event.slide, target: event.slide }
    case "scroll":
      // A press's own scroll passes the photographs between: none of them is marked on the way.
      if (state.target !== null || event.nearest === state.shown) return state
      return { ...state, shown: event.nearest }
    case "rest":
      // A rest short of the press's photograph ends a scroll that a later press replaced.
      if (state.target !== null && event.nearest !== state.target) return state
      return {
        shown: event.nearest,
        target: null,
        // A rest where the page opened says nothing, until the shopper has moved the row.
        rested: state.rested === null && event.nearest === 0 ? null : event.nearest,
      }
    case "handBack":
      // A touch, a wheel or a key on the row: the shopper moves it now, and the press is over.
      return state.target === null ? state : { ...state, target: null }
  }
}
