import { FetchError } from "@medusajs/js-sdk"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { readStore } from "@/lib/medusa/request"
import { reportFailure } from "@/lib/report"

import { readCatalog, readNewest, readPiece, readSimilar, regionId } from "./pieces"

// Which cache tag each catalogue read carries (ADR 0050), with the Store API read and Next.js's
// cache stubbed. "use cache" does nothing under Vitest, so these cases read the calls that name
// the tag and the lifetime. The tag is what POST /api/revalidate expires.

const { cacheLife, cacheTag, connection } = vi.hoisted(() => ({
  cacheLife: vi.fn(),
  cacheTag: vi.fn(),
  connection: vi.fn(async () => {}),
}))
vi.mock("next/cache", () => ({ cacheLife, cacheTag }))
vi.mock("next/server", () => ({ connection }))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/report", () => ({ reportFailure: vi.fn() }))
vi.mock("@/lib/medusa/request", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/medusa/request")>()),
  readStore: vi.fn(),
}))

const store = vi.mocked(readStore)
const REGION = "reg_01KB2Z6X4Q8MJ3T5V7W9Y0A1C2"

beforeEach(() => {
  vi.clearAllMocks()
  store.mockImplementation(
    async (_schema, path) =>
      (path === "/store/regions"
        ? { regions: [{ id: REGION }] }
        : { products: [], count: 0 }) as never
  )
})

describe("the catalogue's reads", () => {
  it("keep the stall for an hour under the catalogue's tag, and the region under the settings'", async () => {
    await readCatalog()

    expect(cacheTag.mock.calls).toEqual([["catalog"], ["settings"]])
    expect(cacheLife.mock.calls).toEqual([["hours"], ["hours"]])
  })

  it("keep a piece under the catalogue's tag, and read nothing for a handle of the wrong shape", async () => {
    expect(await readPiece("no such/piece")).toBeNull()
    expect(store).not.toHaveBeenCalled()

    await readPiece("sabai-basket")
    expect(cacheTag.mock.calls).toEqual([["catalog"], ["settings"]])
  })

  it("wait for the request before a cached read, so no build asks Medusa", async () => {
    await readCatalog()

    expect(connection.mock.invocationCallOrder[0]).toBeLessThan(
      store.mock.invocationCallOrder[0] ?? 0
    )
  })

  it("send no shopper's token or cart id, so every shopper can share an entry", async () => {
    await Promise.all([readCatalog(), readPiece("sabai-basket"), regionId()])

    expect(store).toHaveBeenCalled()
    for (const call of store.mock.calls) expect(call[3]).toBeUndefined()
  })

  it("list the stall newest first, and pieces saved in the same moment by their handle", async () => {
    const product = (handle: string, created_at: string) => ({
      handle,
      title: handle,
      created_at,
      variants: [{ calculated_price: { calculated_amount: 750 } }],
    })
    store.mockImplementation(
      async (_schema, path) =>
        (path === "/store/regions"
          ? { regions: [{ id: REGION }] }
          : {
              products: [
                product("c-earlier", "2026-12-01T09:00:00.000Z"),
                product("b-later", "2026-12-01T10:00:00.000Z"),
                product("a-earlier", "2026-12-01T09:00:00.000Z"),
              ],
              count: 3,
            }) as never
    )

    const { cards, total } = await readCatalog()

    expect(cards.map((piece) => piece.handle)).toEqual(["b-later", "a-earlier", "c-earlier"])
    expect(total).toBe(3)
  })

  it("ask Medusa for each piece's categories, and list one category from the same read", async () => {
    const product = (handle: string, ...categories: string[]) => ({
      handle,
      title: handle,
      created_at: "2026-12-01T09:00:00.000Z",
      categories: categories.map((category) => ({ handle: category })),
      variants: [{ calculated_price: { calculated_amount: 750 } }],
    })
    store.mockImplementation(
      async (_schema, path) =>
        (path === "/store/regions"
          ? { regions: [{ id: REGION }] }
          : {
              products: [
                product("a-stole", "textiles"),
                product("b-owl", "art"),
                product("c-bare"),
              ],
              count: 3,
            }) as never
    )

    const { cards, total } = await readCatalog({ category: "textiles" })

    expect(cards.map((piece) => piece.handle)).toEqual(["a-stole"])
    expect(total).toBe(1)
    const stallRead = store.mock.calls.find(([, path]) => path === "/store/products")
    // The whole relation: Medusa drops a field under it, such as "categories.handle", in silence.
    expect(stallRead?.[2]?.fields).toContain(",*categories,")
    // No category in the query: the filter is the storefront's, over the one cached read.
    expect(stallRead?.[2]).not.toHaveProperty("category_id")
  })

  it("ask Medusa for a piece's categories with the piece, as the whole relation", async () => {
    await readPiece("sabai-basket")

    const pieceRead = store.mock.calls.find(([, path]) => path === "/store/products")
    expect(pieceRead?.[2]).toMatchObject({ handle: "sabai-basket", limit: 1 })
    expect(pieceRead?.[2]?.fields).toContain(",*categories,")
  })

  it("ask Medusa for each piece's product type, and filter by it from the same read", async () => {
    const product = (handle: string, type: string | null) => ({
      handle,
      title: handle,
      created_at: "2026-12-01T09:00:00.000Z",
      type: type === null ? null : { value: type },
      variants: [{ calculated_price: { calculated_amount: 450 } }],
    })
    store.mockImplementation(
      async (_schema, path) =>
        (path === "/store/regions"
          ? { regions: [{ id: REGION }] }
          : {
              products: [
                product("a-diary", "Diary"),
                product("b-tray", "Tray"),
                product("c-bare", null),
              ],
              count: 3,
            }) as never
    )

    const { cards, facets } = await readCatalog({ type: ["diary"] })

    expect(cards.map((piece) => piece.handle)).toEqual(["a-diary"])
    expect(facets.type.map(({ key }) => key)).toEqual(["diary", "tray"])
    const stallRead = store.mock.calls.find(([, path]) => path === "/store/products")
    // The whole relation, as with the categories.
    expect(stallRead?.[2]?.fields).toContain(",*type,")
    expect(stallRead?.[2]).not.toHaveProperty("type_id")
  })
})

describe("readSimilar", () => {
  const product = (handle: string, ...categories: string[]) => ({
    handle,
    title: handle,
    created_at: "2026-12-01T09:00:00.000Z",
    categories: categories.map((category) => ({ handle: category })),
    variants: [{ calculated_price: { calculated_amount: 750 } }],
  })

  it("works a piece's similar pieces out of the cached stall and categories, asking for no piece", async () => {
    const answers: Record<string, unknown> = {
      "/store/regions": { regions: [{ id: REGION }] },
      "/store/product-categories": {
        product_categories: [{ name: "Art", handle: "art", description: null }],
      },
      "/store/products": {
        products: [
          product("a-owl", "art"),
          product("b-stole", "textiles", "featured"),
          product("c-mask", "art", "featured"),
          product("d-tray", "art"),
        ],
        count: 4,
      },
    }
    store.mockImplementation(async (_schema, path) => answers[path] as never)

    const similar = await readSimilar("c-mask")

    expect(similar.map((piece) => piece.handle)).toEqual(["a-owl", "d-tray"])
    expect(store.mock.calls.map(([, path]) => path).sort()).toEqual([
      "/store/product-categories",
      "/store/products",
      "/store/regions",
    ])
    for (const call of store.mock.calls) expect(call[2]).not.toHaveProperty("handle")
    expect(new Set(cacheTag.mock.calls.flat())).toEqual(new Set(["catalog", "settings"]))
  })

  it("leaves the row out when a read fails, reported by its label alone", async () => {
    const down = new FetchError("Service Unavailable", "Service Unavailable", 503)
    store.mockRejectedValue(down)
    expect(await readSimilar("c-mask")).toEqual([])
    expect(reportFailure).toHaveBeenCalledExactlyOnceWith("similar_pieces_unavailable", down)
  })

  it("reads nothing for a handle of the wrong shape", async () => {
    expect(await readSimilar("no such/piece")).toEqual([])
    expect(store).not.toHaveBeenCalled()
  })
})

describe("readNewest", () => {
  const product = (handle: string, created_at: string) => ({
    handle,
    title: handle,
    created_at,
    variants: [{ calculated_price: { calculated_amount: 750 } }],
  })

  it("gives the stall's newest pieces, as many as asked, from the cached read", async () => {
    store.mockImplementation(
      async (_schema, path) =>
        (path === "/store/regions"
          ? { regions: [{ id: REGION }] }
          : {
              products: ["a", "b", "c", "d", "e"].map((handle, day) =>
                product(handle, `2026-12-0${day + 1}T09:00:00.000Z`)
              ),
              count: 5,
            }) as never
    )

    expect((await readNewest(4)).map((piece) => piece.handle)).toEqual(["e", "d", "c", "b"])
    expect(cacheTag.mock.calls).toEqual([["catalog"], ["settings"]])
  })

  it("leaves the row out when the stall can't be read, reported by its label alone", async () => {
    const down = new FetchError("Service Unavailable", "Service Unavailable", 503)
    store.mockRejectedValue(down)
    expect(await readNewest(4)).toEqual([])
    expect(reportFailure).toHaveBeenCalledExactlyOnceWith("newest_pieces_unavailable", down)
  })

  it("lets a prerender stop at the wait for the request, and reports no failure", async () => {
    const stopped = new Error("The prerender stopped")
    connection.mockRejectedValueOnce(stopped)
    await expect(readNewest(4)).rejects.toBe(stopped)
    expect(reportFailure).not.toHaveBeenCalled()
  })
})
