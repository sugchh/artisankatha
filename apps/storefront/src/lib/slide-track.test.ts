import { describe, expect, it } from "vitest"

import { nearestSlide, nextTrack, OPENED, type TrackEvent } from "./slide-track"

// The gallery's row as its island records it, one event at a time. Scrolling a real row needs a
// browser: product.spec.ts's case "the gallery's dots on a phone …" checks the island over it.
const after = (...events: TrackEvent[]) => events.reduce(nextTrack, OPENED)
const press = (slide: number) => ({ type: "press", slide }) as const
const scroll = (nearest: number) => ({ type: "scroll", nearest }) as const
const rest = (nearest: number) => ({ type: "rest", nearest }) as const
const handBack = { type: "handBack" } as const

describe("a gallery's row", () => {
  it("opens on the first photograph with nothing said, and a rest there says nothing either", () => {
    expect(OPENED).toEqual({ shown: 0, target: null, rested: null })
    expect(after(rest(0))).toEqual(OPENED)
  })

  it("marks the photograph nearest as the shopper scrolls, and says it when the row comes to rest", () => {
    expect(after(scroll(1))).toEqual({ shown: 1, target: null, rested: null })
    expect(after(scroll(1), scroll(2), rest(2))).toEqual({ shown: 2, target: null, rested: 2 })
    // The first photograph is said too, once the shopper has moved the row back to it.
    expect(after(scroll(1), rest(1), scroll(0), rest(0)).rested).toBe(0)
  })

  it("marks a pressed photograph at once, and none of those its scroll passes on the way", () => {
    expect(after(press(2))).toEqual({ shown: 2, target: 2, rested: null })
    expect(after(press(2), scroll(1))).toEqual({ shown: 2, target: 2, rested: null })
    expect(after(press(2), scroll(1), scroll(2), rest(2))).toEqual({
      shown: 2,
      target: null,
      rested: 2,
    })
  })

  it("passes over a rest short of the pressed photograph, which ends a scroll the press replaced", () => {
    expect(after(press(2), scroll(1), press(0), rest(1))).toEqual({
      shown: 0,
      target: 0,
      rested: null,
    })
  })

  it("hands the row back to the shopper on a touch, a wheel or a key, so their scroll marks again", () => {
    expect(after(press(2), handBack, scroll(1))).toEqual({ shown: 1, target: null, rested: null })
  })

  it("keeps the same record when nothing changes, so the island draws nothing again", () => {
    const state = after(scroll(1))
    expect(nextTrack(state, scroll(1))).toBe(state)
    expect(nextTrack(state, handBack)).toBe(state)
  })
})

describe("the photograph nearest a row's scroll position", () => {
  it("is the one the row is closest to, and always one of the row's", () => {
    expect(nearestSlide(0, 320, 3)).toBe(0)
    expect(nearestSlide(150, 320, 3)).toBe(0)
    expect(nearestSlide(170, 320, 3)).toBe(1)
    // A bounce past either end, and a row not drawn yet.
    expect(nearestSlide(9999, 320, 3)).toBe(2)
    expect(nearestSlide(-12, 320, 3)).toBe(0)
    expect(nearestSlide(100, 0, 3)).toBe(0)
  })
})
