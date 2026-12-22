import { describe, expect, it } from "vitest"

import { followScroll } from "./scroll-way"

describe("followScroll", () => {
  it("says which way the page went since the last time", () => {
    const follow = followScroll(0)
    expect(follow(120, 1000)).toBe("down")
    expect(follow(121, 1000)).toBe("down")
    expect(follow(90, 1000)).toBe("up")
  })

  it("says nothing while the page stands still", () => {
    const follow = followScroll(300)
    expect(follow(300, 1000)).toBeNull()
  })

  // Safari lets a page bounce past its ends and reports each position on the way back.
  it("takes the bounce back from the page's foot for no way up", () => {
    const follow = followScroll(900)
    expect(follow(1000, 1000)).toBe("down")
    expect(follow(1060, 1000)).toBeNull()
    expect(follow(1020, 1000)).toBeNull()
    expect(follow(1000, 1000)).toBeNull()
  })

  it("takes the bounce back from the page's top for no way down", () => {
    const follow = followScroll(40)
    expect(follow(0, 1000)).toBe("up")
    expect(follow(-50, 1000)).toBeNull()
    expect(follow(-10, 1000)).toBeNull()
    expect(follow(0, 1000)).toBeNull()
  })
})
