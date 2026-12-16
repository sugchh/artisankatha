import { StorefrontResponse } from "@artisankatha/shared"

import { orderingOf, storefrontOf, withOrdering } from "../ordering"

// The seams are the store's record as Query answers it, the two answers made from it, and the
// metadata a save writes. The first block is the old store's storefront.unit.spec.ts.

describe("storefrontOf", () => {
  it("answers the store's name and its pause with the date ordering reopens", () => {
    const body = storefrontOf({
      name: "ArtisanKatha",
      metadata: { v: 3, ordering_paused: true, paused_until: "2026-10-12" },
    })
    expect(body).toEqual({
      store: { name: "ArtisanKatha", ordering_paused: true, paused_until: "2026-10-12" },
    })
    expect(StorefrontResponse.parse(body)).toEqual(body)
  })

  it("answers a pause with no date as null", () => {
    expect(
      storefrontOf({ name: "ArtisanKatha", metadata: { v: 3, ordering_paused: true } })
    ).toEqual({ store: { name: "ArtisanKatha", ordering_paused: true, paused_until: null } })
  })

  it("answers a store without switches as open, as the attempt start reads it", () => {
    expect(storefrontOf({ name: "ArtisanKatha", metadata: null })).toEqual({
      store: { name: "ArtisanKatha", ordering_paused: false, paused_until: null },
    })
  })
})

describe("withOrdering", () => {
  const OPEN = { v: 3, ordering_paused: false, dispatch_holidays: "2026-11-08, 9 November" }

  it("pauses ordering with its day, and keeps everything else as it stands, a mistyped holiday too", () => {
    const paused = withOrdering(
      { ...OPEN, note: "mine" },
      { ordering_paused: true, paused_until: "2026-11-12" }
    )

    expect(paused).toEqual({
      ...OPEN,
      note: "mine",
      ordering_paused: true,
      paused_until: "2026-11-12",
    })
    expect(orderingOf(paused)).toEqual({
      ordering: { ordering_paused: true, paused_until: "2026-11-12" },
    })
  })

  it("drops the last pause's day when a pause names none, and when ordering opens", () => {
    const before = { ...OPEN, ordering_paused: true, paused_until: "2026-11-12" }

    expect(withOrdering(before, { ordering_paused: true, paused_until: null })).toEqual({
      ...OPEN,
      ordering_paused: true,
    })
    expect(withOrdering(before, { ordering_paused: false })).toEqual(OPEN)
  })

  it("writes whole switches over metadata that held none, or a shape the store can't read", () => {
    const written = { v: 3, ordering_paused: true, dispatch_holidays: "" }

    expect(withOrdering(null, { ordering_paused: true, paused_until: null })).toEqual(written)
    expect(
      withOrdering({ v: 2, ordering_paused: "no" }, { ordering_paused: true, paused_until: null })
    ).toEqual(written)
  })
})
