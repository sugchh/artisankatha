import { z } from "zod"

import { isoDate } from "./contracts/days"

// What the store keeps in a Medusa record's metadata, each with a version, so a later shape can
// read an earlier one: the store switches, an item type's SKU code and plural, and an arrival
// batch's day.

// The store switches: the business values the operator changes in Admin without a release, under
// Settings › Store. Whether ordering is paused and the day it reopens, which the Ordering form
// there saves and the pause notice reads (ADR 0126), and the dispatch holidays, which the delivery
// promise skips. setup-store writes them, and the seed fills in the national holidays, which the
// operator changes in the metadata editor. That editor saves the whole metadata, an emptied row as
// an empty string, and only plain values, so the holidays are one line of ISO days parted by
// commas, "2026-11-08, 2026-11-09", and empty for none.
const PAUSED_UNTIL = isoDate.optional().or(z.literal("").transform(() => undefined))

const isIsoDate = (entry: string) => isoDate.safeParse(entry).success

/**
 * The holidays' line as the editor holds it, and its entries: what lies between the commas,
 * trimmed. One codec reads the line and writes it, so the two ways never part.
 */
const HolidayLine = z.codec(z.string(), z.array(z.string()), {
  decode: (line) =>
    line
      .split(",")
      .map((entry) => entry.trim())
      .filter((entry) => entry !== ""),
  encode: (entries) => entries.join(", "),
})

export const StoreMetaV3 = z.object({
  v: z.literal(3),
  ordering_paused: z.boolean(),
  paused_until: PAUSED_UNTIL,
  // Each message names the entry, so the operator finds the typo.
  dispatch_holidays: z
    .string()
    .default("")
    .superRefine((line, context) => {
      for (const entry of HolidayLine.decode(line).filter((entry) => !isIsoDate(entry))) {
        context.addIssue({ code: "custom", message: `"${entry}" is not a YYYY-MM-DD date` })
      }
    }),
})

// On read, a day that isn't one is no day, so a typo in the editor never makes the switches
// unreadable: a holiday that is no date is left out.
const StoreMetaV3OnRead = StoreMetaV3.extend({
  paused_until: PAUSED_UNTIL.catch(undefined),
  dispatch_holidays: HolidayLine.transform((entries) => entries.filter(isIsoDate)).catch([]),
})

/** The store switches as they are read, with the holidays as a list. */
export type StoreMeta = z.output<typeof StoreMetaV3OnRead>

/**
 * The switches setup-store writes to a store that has none, and the ones a shopper's request goes
 * by while the store's can't be read: ordering open, and no holidays.
 */
export const STORE_META_DEFAULTS: StoreMeta = {
  v: 3,
  ordering_paused: false,
  dispatch_holidays: [],
}

/** The store switches in a store's metadata, or undefined when it holds none it can read. */
export function readStoreMeta(metadata: unknown): StoreMeta | undefined {
  const parsed = StoreMetaV3OnRead.safeParse(metadata)
  return parsed.success ? parsed.data : undefined
}

/** The switches as the store keeps them, the holidays joined into the editor's line. A holiday that is no date throws. */
export function writeStoreMeta(switches: StoreMeta): z.output<typeof StoreMetaV3> {
  return StoreMetaV3.parse({
    ...switches,
    dispatch_holidays: HolidayLine.encode(switches.dispatch_holidays),
  })
}

// An item type's SKU code is the TYPE part of a piece's SKU, three upper-case letters, typed in
// Admin's product type metadata as { "v": 1, "sku_code": "FAN", "plural": "hand fans" }. The plural
// is what a listing of one type counts, as in "9 hand fans". It is optional: without one, or with
// one that isn't words or runs past 60 characters, the listing counts pieces.

/** The item type part of a SKU: three upper-case letters, such as FAN or SAR. */
export const TYPE_SKU_CODE = /^[A-Z]{3}$/

export const TypeMetaV1 = z.object({
  v: z.literal(1),
  sku_code: z.string().regex(TYPE_SKU_CODE, "three upper-case letters"),
  plural: z.string().trim().toLowerCase().min(1).max(60).optional().catch(undefined),
})
export type TypeMeta = z.infer<typeof TypeMetaV1>

/** An item type's metadata, or undefined when it holds no well-formed SKU code. */
export function readTypeMeta(metadata: unknown): TypeMeta | undefined {
  const parsed = TypeMetaV1.safeParse(metadata)
  return parsed.success ? parsed.data : undefined
}

/**
 * An arrival batch: a Medusa collection whose metadata says the day its pieces arrived, read in
 * IST, and an optional note on the batch, as { "v": 1, "arrived_on": "2026-09-25" }. A piece's
 * "Arrived 25 Sept" badge and the home's plate read it.
 */
export const ArrivalBatchV1 = z.object({
  v: z.literal(1),
  arrived_on: isoDate,
  note: z.string().max(120).optional(),
})
export type ArrivalBatch = z.infer<typeof ArrivalBatchV1>

/** A collection's metadata as an arrival batch, or undefined when it holds no well-formed day. */
export function readArrivalBatch(metadata: unknown): ArrivalBatch | undefined {
  const parsed = ArrivalBatchV1.safeParse(metadata)
  return parsed.success ? parsed.data : undefined
}
