import { paise } from "@artisankatha/shared"
import { logger } from "@medusajs/framework/logger"
import type { MedusaContainer } from "@medusajs/framework/types"

import { forgetShownPieces, loadCatalogue, readCatalogue } from "../load"
import type { ShownPiece } from "../shape"

// The copy of the shown pieces in Redis, with how many of each craft and item type sold lately, and
// the copy each process holds (ADR 0110), with a Redis of a Map's making that counts its reads. The
// load from Postgres is a stand-in that counts its calls: the route's own test reads Postgres for
// real. Each case names a database of its own, since the process keeps its copy by database between
// cases.

function fakeRedis() {
  const values = new Map<string, string>()
  const expiries = new Map<string, number>()
  const reads: string[] = []
  return {
    values,
    expiries,
    reads,
    async get(key: string) {
      reads.push(key)
      return values.get(key) ?? null
    },
    async set(key: string, value: string, _mode: "EX", seconds: number) {
      values.set(key, value)
      expiries.set(key, seconds)
      return "OK" as const
    },
    async incr(key: string) {
      const next = Number(values.get(key) ?? "0") + 1
      values.set(key, String(next))
      return next
    },
  }
}

const closed = async () => {
  throw new Error("Connection is closed.")
}
const broken = { get: closed, set: closed, incr: closed }

/** A container whose config names a database, as Medusa's own does. */
const backendOf = (database: string) =>
  ({
    resolve: () => ({
      projectConfig: { databaseUrl: `postgres://postgres@127.0.0.1:5434/${database}` },
    }),
  }) as unknown as MedusaContainer

function shown(handle: string): ShownPiece {
  return {
    card: {
      id: `prod_${handle}`,
      handle,
      title: handle,
      craft: { handle: "dokra", name: "Dokra" },
      district: "Bankura",
      image: null,
      price_paise: paise(95000),
      stock_nature: "small_batch",
      is_assorted: false,
      availability: "in_stock",
      available_quantity: 2,
      arrived_on: null,
      updated_at: "2026-12-01T10:00:00.000Z",
    },
    created_at: "2026-12-01T10:00:00.000Z",
    type: { key: "figurine", label: "Figurine", plural: "figurines" },
    categories: ["art"],
    batch: null,
    search_text: "",
    product: {
      handle,
      title: handle,
      subtitle: null,
      description: null,
      type: { slug: "figurine", value: "Figurine" },
      category: { handle: "art", name: "Art" },
      images: [],
    },
    variants: [
      {
        id: `variant_${handle}`,
        title: "One size",
        sku: "DOKRA-FIG-001",
        price_paise: paise(95000),
        options: [{ title: "Size", value: "One size" }],
        availability: "in_stock",
        available_quantity: 2,
      },
    ],
    facts: {
      craft_key: "dokra",
      state_code: "in-wb",
      state_name: "West Bengal",
      district: "Bankura",
      cluster: null,
      whats_included: { items: [{ quantity: 1, item: "figurine" }], excludes: [] },
      is_assorted: false,
      assorted_note: null,
      stock_nature: "small_batch",
      stock_nature_words: null,
      dispatch_days_min: 1,
      dispatch_days_max: 2,
      cod_eligible: true,
      returnable: true,
      making_method: "Lost-wax cast",
      loom_type: null,
      materials: ["brass"],
      specs: [{ term: "Height", value: "12", unit: "cm" }],
      care_text: null,
      gst_rate_class: "flat_18",
    },
  }
}
const owl = shown("dokra-owl")
const horse = shown("dokra-horse")

const SOLD = { craft: { dokra: 4 }, type: { figurine: 4 } }
const counted = (pieces: readonly ShownPiece[]) =>
  jest.fn(async () => ({ pieces: [...pieces], sold: SOLD }))

/** The pieces of the catalogue that a read answers. */
const shownPieces = async (...read: Parameters<typeof readCatalogue>) =>
  (await readCatalogue(...read)).pieces

describe("readCatalogue", () => {
  it("loads once, keeps the copy for an hour, and answers the next read from it", async () => {
    const redis = fakeRedis()
    const load = counted([owl])
    const scope = backendOf("keeps")

    expect(await shownPieces(scope, redis as never, load)).toEqual([owl])
    expect(await shownPieces(scope, redis as never, load)).toEqual([owl])
    expect(load).toHaveBeenCalledTimes(1)
    expect([...redis.expiries.values()]).toEqual([3600])
  })

  it("reads the copy once for each generation, and then only the generation", async () => {
    const redis = fakeRedis()
    const scope = backendOf("reads")
    await shownPieces(scope, redis as never, counted([owl]))
    await shownPieces(scope, redis as never, counted([owl]))

    const copies = redis.reads.filter((key) => key.includes(":shown:"))
    expect(copies).toEqual(["catalog:127.0.0.1:5434/reads:shown:0"])
    expect(redis.reads.filter((key) => key.endsWith(":generation"))).toHaveLength(2)
  })

  it("loads once for requests that arrive together", async () => {
    const redis = fakeRedis()
    const load = counted([owl])
    const scope = backendOf("together")

    const answers = await Promise.all([
      shownPieces(scope, redis as never, load),
      shownPieces(scope, redis as never, load),
    ])
    expect(answers).toEqual([[owl], [owl]])
    expect(load).toHaveBeenCalledTimes(1)
  })

  it("loads once for requests that arrive together past the copy's hour, whether or not Redis still holds it", async () => {
    const HOUR = 60 * 60 * 1000
    for (const redisHolds of [true, false]) {
      const redis = fakeRedis()
      const scope = backendOf(`past-the-hour-${redisHolds}`)
      const clock = jest.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-15T10:00:00.000Z"))
      try {
        await shownPieces(scope, redis as never, counted([owl]))
        clock.mockReturnValue(Date.parse("2026-12-15T10:00:00.000Z") + HOUR)
        if (!redisHolds) redis.values.clear()
        redis.reads.length = 0

        const load = counted([horse])
        const together = Array.from({ length: 50 }, () => shownPieces(scope, redis as never, load))
        expect(await Promise.all(together)).toEqual(together.map(() => [horse]))
        expect(await shownPieces(scope, redis as never, load)).toEqual([horse])

        expect(load).toHaveBeenCalledTimes(1)
        expect(redis.reads.filter((key) => key.includes(":shown:"))).toHaveLength(1)
      } finally {
        clock.mockRestore()
      }
    }
  })

  it("loads again after a forget, and a load begun before the forget writes a copy nobody reads", async () => {
    const redis = fakeRedis()
    const scope = backendOf("forgets")
    await shownPieces(scope, redis as never, counted([owl]))
    await forgetShownPieces(scope, redis as never)

    // Admin saves a change while this load reads Postgres: its forget lands mid-load.
    const overtaken = jest.fn(async () => {
      await forgetShownPieces(scope, redis as never)
      return { pieces: [owl], sold: SOLD }
    })
    expect(await shownPieces(scope, redis as never, overtaken)).toEqual([owl])

    const fresh = counted([horse])
    expect(await shownPieces(scope, redis as never, fresh)).toEqual([horse])
    expect(fresh).toHaveBeenCalledTimes(1)
  })

  it("takes the place of a copy that isn't JSON or isn't the shape this code writes", async () => {
    const { card, created_at, type, categories } = horse
    const cardsOnly = { card, created_at, type, categories }
    const { craft, district, ...placeless } = card
    for (const [database, text] of [
      ["not-json", "{"],
      ["old-shape", JSON.stringify([{ handle: "dokra-owl", price_paise: 95000 }])],
      ["odd-piece", JSON.stringify({ saved_at: Date.now(), pieces: [{ card: { id: 1 } }] })],
      // A copy a backend before the piece's page wrote: cards with no page parts (ADR 0114).
      ["cards-only", JSON.stringify({ saved_at: Date.now(), pieces: [cardsOnly] })],
      // A copy a backend before the craft pages wrote: cards that name no craft and no district.
      [
        "placeless",
        JSON.stringify({
          saved_at: Date.now(),
          pieces: [{ ...horse, card: placeless }],
          sold: SOLD,
        }),
      ],
      // And one with no count of what sold.
      ["no-sales", JSON.stringify({ saved_at: Date.now(), pieces: [horse] })],
    ] as const) {
      const redis = fakeRedis()
      const scope = backendOf(database)
      redis.values.set(`catalog:127.0.0.1:5434/${database}:shown:0`, text)
      const load = counted([horse])

      expect(await shownPieces(scope, redis as never, load)).toEqual([horse])
      expect(load).toHaveBeenCalledTimes(1)
      const copy = JSON.parse(redis.values.get(`catalog:127.0.0.1:5434/${database}:shown:0`)!)
      expect(copy.pieces).toEqual([horse])
    }
  })

  it("keeps how many sold in the copy with the pieces, for the listing's order", async () => {
    const redis = fakeRedis()
    const load = counted([owl])
    const scope = backendOf("sold")

    expect(await readCatalogue(scope, redis as never, load)).toMatchObject({
      pieces: [owl],
      sold: SOLD,
    })
    const copy = JSON.parse(redis.values.get("catalog:127.0.0.1:5434/sold:shown:0")!)
    expect(copy.sold).toEqual(SOLD)
    expect((await readCatalogue(scope, redis as never, load)).sold).toEqual(SOLD)
    expect(load).toHaveBeenCalledTimes(1)
  })

  it("keeps one copy for each database, so two backends on one Redis never share pieces", async () => {
    const redis = fakeRedis()
    const store = backendOf("store")
    const tests = backendOf("store_e2e")
    await shownPieces(store, redis as never, counted([owl]))

    expect(await shownPieces(tests, redis as never, counted([horse]))).toEqual([horse])
    await forgetShownPieces(tests, redis as never)
    expect(await shownPieces(store, redis as never, counted([horse]))).toEqual([owl])
  })

  it("answers from Postgres when Redis fails, once for requests together, and a forget that fails throws nothing", async () => {
    const load = counted([owl, horse])
    const scope = backendOf("broken")

    const answers = await Promise.all([
      shownPieces(scope, broken as never, load),
      shownPieces(scope, broken as never, load),
    ])
    expect(answers).toEqual([
      [owl, horse],
      [owl, horse],
    ])
    expect(load).toHaveBeenCalledTimes(1)
    await expect(forgetShownPieces(scope, broken as never)).resolves.toBeUndefined()
  })
})

describe("loadCatalogue", () => {
  it("answers the pieces when the orders can't be read, with nothing sold and a warning that names the error alone", async () => {
    const warn = jest.spyOn(logger, "warn").mockImplementation(() => logger)
    // The database's driver puts the statement and its values in the message.
    const timedOut = Object.assign(new Error(`select * from "order" where "id" > 'order_01'`), {
      name: "DriverException",
      code: "57014",
    })
    const graph = jest.fn(async ({ entity }: { entity: string }) => {
      if (entity === "order") throw timedOut
      return { data: [] }
    })
    try {
      expect(await loadCatalogue({ graph } as never)).toEqual({
        pieces: [],
        sold: { craft: {}, type: {} },
      })
      expect(warn.mock.calls).toEqual([["catalog sales read failed: DriverException 57014"]])
    } finally {
      warn.mockRestore()
    }
  })
})
