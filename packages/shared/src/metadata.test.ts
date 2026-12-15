import { describe, expect, it } from "vitest"

import {
  ArrivalBatchV1,
  // @ts-expect-error slice 47: the pause brings the switches' earlier versions
  StoreMetaV2,
  StoreMetaV3,
  TypeMetaV1,
  readArrivalBatch,
  readStoreMeta,
  readTypeMeta,
  writeStoreMeta,
} from "./metadata"

// The old store's metadata.test.ts, its store switches, item type and arrival batch parts. The seam
// is the parser: any metadata value in, the typed value or nothing out, never a throw. The switches
// come at version 3 with the dispatch holidays, which the delivery promise skips; the versions
// before it wait for the pause, which moves them on (slice 47). The file's other parts come with
// their slices: the cart's and the order's with the payment attempt (slice 58).

describe("StoreMetaV3", () => {
  it("fills an empty holiday string when it is absent and takes no date", () => {
    expect(StoreMetaV3.parse({ v: 3, ordering_paused: true })).toEqual({
      v: 3,
      ordering_paused: true,
      dispatch_holidays: "",
    })
  })

  it("keeps the date ordering reopens and the holidays as the editor holds them, and nothing else", () => {
    expect(
      StoreMetaV3.parse({
        v: 3,
        ordering_paused: true,
        paused_until: "2026-10-12",
        pause_message: "Back after Durga Puja.",
        dispatch_holidays: "2026-11-08, 2026-11-09",
      })
    ).toEqual({
      v: 3,
      ordering_paused: true,
      paused_until: "2026-10-12",
      dispatch_holidays: "2026-11-08, 2026-11-09",
    })
  })

  it("reads a date row emptied in the editor as no date", () => {
    expect(StoreMetaV3.parse({ v: 3, ordering_paused: true, paused_until: "" })).toEqual({
      v: 3,
      ordering_paused: true,
      dispatch_holidays: "",
    })
  })

  it("refuses a date that is not one, and names each holiday that is no date", () => {
    expect(
      StoreMetaV3.safeParse({ v: 3, ordering_paused: true, paused_until: "12 October" }).success
    ).toBe(false)
    const holidays = StoreMetaV3.safeParse({
      v: 3,
      ordering_paused: false,
      dispatch_holidays: "2026-11-08, 8 November, 2026-11-31",
    })
    expect(holidays.error?.issues.map(({ path, message }) => ({ path, message }))).toEqual([
      { path: ["dispatch_holidays"], message: '"8 November" is not a YYYY-MM-DD date' },
      { path: ["dispatch_holidays"], message: '"2026-11-31" is not a YYYY-MM-DD date' },
    ])
  })
})

describe("writeStoreMeta", () => {
  it("writes the switches as version 3 stores them, the holidays as the line the editor holds, which reads back as the list", () => {
    const written = writeStoreMeta({
      v: 3,
      ordering_paused: true,
      paused_until: "2026-11-12",
      dispatch_holidays: ["2026-11-08", "2026-11-09"],
    })
    expect(written).toEqual({
      v: 3,
      ordering_paused: true,
      paused_until: "2026-11-12",
      dispatch_holidays: "2026-11-08, 2026-11-09",
    })
    expect(readStoreMeta(written)).toEqual({
      v: 3,
      ordering_paused: true,
      paused_until: "2026-11-12",
      dispatch_holidays: ["2026-11-08", "2026-11-09"],
    })
    expect(writeStoreMeta({ v: 3, ordering_paused: false, dispatch_holidays: [] })).toEqual({
      v: 3,
      ordering_paused: false,
      dispatch_holidays: "",
    })
  })

  it("refuses to write a holiday that is no date", () => {
    expect(() =>
      writeStoreMeta({ v: 3, ordering_paused: false, dispatch_holidays: ["8 November"] })
    ).toThrow(/8 November.{0,2} is not a YYYY-MM-DD date/)
  })
})

describe("StoreMetaV2", () => {
  it.skip("slice 47: keeps the date ordering reopens and the holidays as a list of ISO dates", () => {
    expect(
      StoreMetaV2.parse({
        v: 2,
        ordering_paused: true,
        paused_until: "2026-10-12",
        dispatch_holidays: ["2026-10-20", "2026-10-21"],
      })
    ).toEqual({
      v: 2,
      ordering_paused: true,
      paused_until: "2026-10-12",
      dispatch_holidays: ["2026-10-20", "2026-10-21"],
    })
    expect(
      StoreMetaV2.safeParse({ v: 2, ordering_paused: false, dispatch_holidays: ["20 Oct 2026"] })
        .success
    ).toBe(false)
  })
})

describe("readStoreMeta", () => {
  it("reads version 3's holidays, ISO dates parted by commas as the editor holds them, as the list", () => {
    expect(
      readStoreMeta({
        v: 3,
        ordering_paused: true,
        paused_until: "2026-10-12",
        dispatch_holidays: "2026-11-08, 2026-11-09,2026-11-10 ",
      })
    ).toEqual({
      v: 3,
      ordering_paused: true,
      paused_until: "2026-10-12",
      dispatch_holidays: ["2026-11-08", "2026-11-09", "2026-11-10"],
    })
  })

  it("leaves out a holiday that is no date, so a typo never makes the switches unreadable", () => {
    expect(
      readStoreMeta({
        v: 3,
        ordering_paused: true,
        dispatch_holidays: "2026-11-08, 9 November, 2026-11-31, , 2026-11-10,",
      })
    ).toEqual({
      v: 3,
      ordering_paused: true,
      dispatch_holidays: ["2026-11-08", "2026-11-10"],
    })
    // The editor turns a lone number into one: it is no list of dates either.
    expect(readStoreMeta({ v: 3, ordering_paused: false, dispatch_holidays: 20261108 })).toEqual({
      v: 3,
      ordering_paused: false,
      dispatch_holidays: [],
    })
  })

  it("reads an emptied or absent holiday row as no holidays", () => {
    for (const dispatch_holidays of ["", " ", undefined]) {
      expect(readStoreMeta({ v: 3, ordering_paused: false, dispatch_holidays })).toEqual({
        v: 3,
        ordering_paused: false,
        dispatch_holidays: [],
      })
    }
  })

  it.skip("slice 47: reads a stored version 2 as version 3 with its date and its list", () => {
    expect(
      readStoreMeta({
        v: 2,
        ordering_paused: true,
        paused_until: "2026-10-12",
        dispatch_holidays: ["2026-10-20"],
      })
    ).toEqual({
      v: 3,
      ordering_paused: true,
      paused_until: "2026-10-12",
      dispatch_holidays: ["2026-10-20"],
    })
    expect(readStoreMeta({ v: 2, ordering_paused: false })).toEqual({
      v: 3,
      ordering_paused: false,
      dispatch_holidays: [],
    })
  })

  it.skip("slice 47: reads a stored version 1 as version 3 with no date and its list, whatever its pause_message holds", () => {
    expect(
      readStoreMeta({
        v: 1,
        ordering_paused: true,
        pause_message: "Back after Durga Puja.",
        dispatch_holidays: ["2026-10-20"],
      })
    ).toEqual({ v: 3, ordering_paused: true, dispatch_holidays: ["2026-10-20"] })
    expect(readStoreMeta({ v: 1, ordering_paused: false })).toEqual({
      v: 3,
      ordering_paused: false,
      dispatch_holidays: [],
    })
    expect(readStoreMeta({ v: 1, ordering_paused: true, pause_message: "x".repeat(161) })).toEqual({
      v: 3,
      ordering_paused: true,
      dispatch_holidays: [],
    })
  })

  it.skip("slice 47: reads a date that is not one as no date, so a typo never lifts the pause", () => {
    for (const v of [2, 3]) {
      expect(readStoreMeta({ v, ordering_paused: true, paused_until: "12/10/2026" })).toEqual({
        v: 3,
        ordering_paused: true,
        dispatch_holidays: [],
      })
    }
  })

  it("treats a missing or malformed value as absent instead of throwing", () => {
    expect(readStoreMeta(null)).toBeUndefined()
    expect(readStoreMeta(undefined)).toBeUndefined()
    expect(readStoreMeta({})).toBeUndefined()
    expect(readStoreMeta({ v: 4, ordering_paused: true })).toBeUndefined()
    expect(readStoreMeta({ v: "3", ordering_paused: true })).toBeUndefined()
    expect(readStoreMeta({ v: 3, ordering_paused: "yes" })).toBeUndefined()
    expect(readStoreMeta("ordering_paused")).toBeUndefined()
  })
})

describe("TypeMetaV1 and readTypeMeta", () => {
  it("keeps the item type's three-letter SKU code and treats anything else as absent", () => {
    expect(readTypeMeta({ v: 1, sku_code: "SAR" })).toEqual({ v: 1, sku_code: "SAR" })
    expect(TypeMetaV1.safeParse({ v: 1, sku_code: "sar" }).success).toBe(false)
    expect(TypeMetaV1.safeParse({ v: 1, sku_code: "SARE" }).success).toBe(false)
    expect(readTypeMeta(null)).toBeUndefined()
    expect(readTypeMeta({ sku_code: "SAR" })).toBeUndefined()
  })

  it("keeps the item type's plural in lower case, and reads a blank or odd one as none without losing the code", () => {
    expect(readTypeMeta({ v: 1, sku_code: "DIA", plural: "diaries" })).toEqual({
      v: 1,
      sku_code: "DIA",
      plural: "diaries",
    })
    expect(readTypeMeta({ v: 1, sku_code: "SPC", plural: " Spectacle Cases " })?.plural).toBe(
      "spectacle cases"
    )
    expect(readTypeMeta({ v: 1, sku_code: "DIA", plural: "  " })).toEqual({ v: 1, sku_code: "DIA" })
    expect(readTypeMeta({ v: 1, sku_code: "DIA", plural: 2 })).toEqual({ v: 1, sku_code: "DIA" })
  })

  it("reads a plural of 60 characters at most, and a longer one as none", () => {
    const plural = "x".repeat(60)
    expect(readTypeMeta({ v: 1, sku_code: "DIA", plural })?.plural).toBe(plural)
    expect(readTypeMeta({ v: 1, sku_code: "DIA", plural: `${plural}x` })).toEqual({
      v: 1,
      sku_code: "DIA",
    })
  })
})

describe("ArrivalBatchV1 and readArrivalBatch", () => {
  it("keeps the arrival date and a note of at most 120 characters", () => {
    expect(readArrivalBatch({ v: 1, arrived_on: "2026-09-25" })).toEqual({
      v: 1,
      arrived_on: "2026-09-25",
    })
    expect(
      readArrivalBatch({ v: 1, arrived_on: "2026-09-25", note: "From Nanoor and Bolpur." })
    ).toEqual({ v: 1, arrived_on: "2026-09-25", note: "From Nanoor and Bolpur." })
    expect(ArrivalBatchV1.safeParse({ v: 1, arrived_on: "25 September" }).success).toBe(false)
    expect(
      ArrivalBatchV1.safeParse({ v: 1, arrived_on: "2026-09-25", note: "x".repeat(121) }).success
    ).toBe(false)
    expect(readArrivalBatch({ arrived_on: "2026-09-25" })).toBeUndefined()
    expect(readArrivalBatch(undefined)).toBeUndefined()
  })
})
