import { CatalogProductResponse, CatalogResult } from "@artisankatha/shared"
import { FetchError } from "@medusajs/js-sdk"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { craftValue, photo, product, typeValue } from "@/lib/catalogue.fixtures"
import { readCartId } from "@/lib/medusa/cookies"
import { readStore } from "@/lib/medusa/request"
import { reportFailure } from "@/lib/report"

import {
  readAvailable,
  readCatalog,
  readCraftCount,
  readItemTypes,
  readListedPieces,
  readMenuCrafts,
  readNewest,
  readPiece,
  readPieceCount,
  readProduct,
  readStock,
  regionId,
} from "./pieces"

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
// A shopper with a bag, unless a case says otherwise.
vi.mock("@/lib/medusa/cookies", () => ({
  readCartId: vi.fn(async () => "cart_01KB2Z6X4Q8MJ3T5V7W9Y0A1C2"),
}))
vi.mock("@/lib/medusa/request", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/medusa/request")>()),
  readStore: vi.fn(),
}))

const store = vi.mocked(readStore)
const cartId = vi.mocked(readCartId)
const REGION = "reg_01KB2Z6X4Q8MJ3T5V7W9Y0A1C2"

/** A card as GET /store/catalog answers it. */
const card = (handle: string, over: Record<string, unknown> = {}) => ({
  id: `prod_${handle}`,
  handle,
  title: `Piece ${handle}`,
  craft: { handle: "kantha", name: "Kantha" },
  district: "Birbhum",
  image: { url: `https://media.test/${handle}.webp`, alt: `Piece ${handle}` },
  price_paise: 75_000,
  stock_nature: "small_batch",
  is_assorted: false,
  availability: "in_stock",
  available_quantity: 3,
  arrived_on: null,
  updated_at: "2026-12-01T09:00:00.000Z",
  ...over,
})

/** A page of a listing as GET /store/catalog answers it, with these cards. */
const answer = (cards: readonly unknown[], over: Record<string, unknown> = {}) => ({
  cards,
  total: cards.length,
  page: 1,
  page_size: 24,
  page_count: cards.length === 0 ? 0 : 1,
  facets: { craft: [], type: [], price: [] },
  batches: [],
  applied: {
    q: null,
    category: null,
    batch: null,
    in_craft: null,
    craft: [],
    type: [],
    price: [],
    sort: "newest",
  },
  did_you_mean: null,
  ...over,
})

/** What each Store API path answers in a case: the region, an empty listing, and no product. */
let answers: Record<string, unknown> = {}

beforeEach(() => {
  vi.clearAllMocks()
  answers = {
    "/store/regions": { regions: [{ id: REGION }] },
    "/store/catalog": answer([]),
    "/store/catalog/products/sabai-basket": product({ product: { handle: "sabai-basket" } }),
  }
  store.mockImplementation(
    async (_schema, path) => (answers[path] ?? { products: [], count: 0 }) as never
  )
})

describe("the catalogue's reads", () => {
  it("keep a listing for an hour under the catalogue's tag", async () => {
    await readCatalog()

    expect(cacheTag.mock.calls).toEqual([["catalog"]])
    expect(cacheLife.mock.calls).toEqual([["hours"]])
  })

  it("keep a piece under the catalogue's tag, and read nothing for a handle of the wrong shape", async () => {
    expect(await readPiece("no such/piece")).toBeNull()
    expect(store).not.toHaveBeenCalled()

    await readPiece("sabai-basket")
    expect(cacheTag.mock.calls).toEqual([["catalog"]])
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
})

describe("readCatalog", () => {
  it("asks the catalogue route for the listing, and checks the answer with the shared schema", async () => {
    await readCatalog({
      category: "textiles",
      craft: ["kantha"],
      type: ["saree", "stole"],
      price: ["under-1000"],
    })

    expect(store).toHaveBeenCalledExactlyOnceWith(CatalogResult, "/store/catalog", {
      category: "textiles",
      craft: ["kantha"],
      type: ["saree", "stole"],
      price: ["under-1000"],
    })
  })

  it("leaves a default out of the query, so one listing has one cache entry", async () => {
    await readCatalog({ craft: [], type: [], price: [], sort: "newest", page: 1 })
    await readCatalog({ sort: "price_asc", page: 2 })

    expect(store.mock.calls.map(([, , query]) => query)).toEqual([
      {},
      { sort: "price_asc", page: 2 },
    ])
  })

  it("asks with a search's term, beside the filters", async () => {
    await readCatalog({ q: "kantha", craft: ["dokra"] })

    expect(store.mock.calls.map(([, , query]) => query)).toEqual([
      { q: "kantha", craft: ["dokra"] },
    ])
  })

  it("keeps a facet's first 20 values and drops one over 100 characters, so the route never refuses an address", async () => {
    const many = Array.from({ length: 25 }, (_, index) => `type-${index}`)
    await readCatalog({ type: many, price: ["x".repeat(101)] })

    expect(store.mock.calls.map(([, , query]) => query)).toEqual([{ type: many.slice(0, 20) }])
  })

  it("hands each card to the page as a piece: its handle, title, price, first photograph, badge and count", async () => {
    const facets = {
      craft: [{ key: "kantha", label: "Kantha", count: 1, images: [] }],
      type: [{ key: "saree", label: "Saree", count: 1, images: [], plural: "sarees" }],
      price: [{ key: "under-1000", label: "Under ₹1,000", count: 1 }],
    }
    answers["/store/catalog"] = answer(
      [card("kantha-stole"), card("dokra-owl", { image: null, price_paise: 120_000 })],
      { total: 26, page: 2, page_count: 2, facets }
    )

    expect(await readCatalog({ page: 2 })).toEqual({
      cards: [
        {
          handle: "kantha-stole",
          title: "Piece kantha-stole",
          craftLine: "Kantha, Birbhum",
          price: 75_000,
          photo: "https://media.test/kantha-stole.webp",
          badge: null,
          left: 3,
        },
        {
          handle: "dokra-owl",
          title: "Piece dokra-owl",
          craftLine: "Kantha, Birbhum",
          price: 120_000,
          photo: null,
          badge: null,
          left: 3,
        },
      ],
      total: 26,
      page: 2,
      page_size: 24,
      page_count: 2,
      facets,
      batches: [],
      did_you_mean: null,
    })
  })

  it("asks for one arrival batch's pieces, and leaves out a handle too long to be one", async () => {
    await readCatalog({ batch: "arrived-kantha" })
    await readCatalog({ batch: "a".repeat(101) })
    expect(store.mock.calls.map(([, , query]) => query)).toEqual([{ batch: "arrived-kantha" }, {}])
  })
})

describe("a craft's pieces", () => {
  it("are asked for by the craft as the listing's scope, beside its filters", async () => {
    await readCatalog({ in_craft: "kantha" })
    await readCatalog({ in_craft: "kantha", type: ["diary"], sort: "price_desc" })
    expect(store.mock.calls.map(([, , query]) => query)).toEqual([
      { in_craft: "kantha" },
      { in_craft: "kantha", type: ["diary"], sort: "price_desc" },
    ])
  })
})

describe("readCraftCount", () => {
  it("counts a craft's pieces for sale from the stall's first page, which the shop shares", async () => {
    const craft = [craftValue("kantha", 35), craftValue("dokra", 11)]
    answers["/store/catalog"] = answer([], { facets: { craft, type: [], price: [] } })
    expect(await readCraftCount("dokra")).toBe(11)
    expect(await readCraftCount("sabai")).toBe(0)
    expect(store.mock.calls.map(([, path, query]) => [path, query])).toEqual([
      ["/store/catalog", {}],
      ["/store/catalog", {}],
    ])
  })
})

describe("readPieceCount", () => {
  it("counts the stall's pieces for a search field's hint, from the same first page", async () => {
    answers["/store/catalog"] = answer([card("kantha-stole")], { total: 73 })
    expect(await readPieceCount()).toBe(73)
    expect(store.mock.calls.map(([, path, query]) => [path, query])).toEqual([
      ["/store/catalog", {}],
    ])
  })
})

describe("readListedPieces", () => {
  it("walks the shop's pages, asked as the shop asks them, and gives each piece's handle and stock", async () => {
    const pages: Record<number, unknown> = {
      1: answer([card("c"), card("b")], { total: 5, page_count: 3 }),
      2: answer([card("a", { availability: "made_to_order" })], { page: 2, page_count: 3 }),
      3: answer([card("z")], { page: 3, page_count: 3 }),
    }
    store.mockImplementation(
      async (_schema, _path, query) => pages[Number(query?.page ?? 1)] as never
    )

    expect(await readListedPieces()).toEqual([
      { handle: "c", availability: "in_stock" },
      { handle: "b", availability: "in_stock" },
      { handle: "a", availability: "made_to_order" },
      { handle: "z", availability: "in_stock" },
    ])
    expect(store.mock.calls.map(([, path, query]) => [path, query])).toEqual([
      ["/store/catalog", {}],
      ["/store/catalog", { page: 2 }],
      ["/store/catalog", { page: 3 }],
    ])
  })

  it("asks once for a shop of one page, or of none", async () => {
    expect(await readListedPieces()).toEqual([])
    expect(store).toHaveBeenCalledOnce()
  })
})

describe("readProduct", () => {
  it("asks the catalogue's product route for the piece, and checks the answer with the shared schema", async () => {
    answers["/store/catalog/products/kantha-stole"] = product()

    expect(await readProduct("kantha-stole")).toEqual(product())
    expect(store).toHaveBeenCalledExactlyOnceWith(
      CatalogProductResponse,
      "/store/catalog/products/kantha-stole"
    )
    expect(cacheLife.mock.calls).toEqual([["hours"]])
  })

  it("answers null for a piece the store doesn't show, which the route answers 404", async () => {
    store.mockRejectedValueOnce(new FetchError("Not Found", "Not Found", 404))
    expect(await readProduct("hidden-piece")).toBeNull()
  })

  it("lets any other failure reach the page's error boundary", async () => {
    store.mockRejectedValueOnce(new FetchError("Bad Gateway", "Bad Gateway", 502))
    await expect(readProduct("kantha-stole")).rejects.toThrow("Bad Gateway")
  })

  it("reads nothing for a handle of the wrong shape", async () => {
    expect(await readProduct("no such/piece")).toBeNull()
    expect(store).not.toHaveBeenCalled()
  })
})

describe("readPiece", () => {
  it("gives the product route's piece as the bag reads it, or null when the store doesn't show it", async () => {
    answers["/store/catalog/products/kantha-stole"] = product()

    expect(await readPiece("kantha-stole")).toMatchObject({
      handle: "kantha-stole",
      variants: [{ id: "variant_1", options: [{ title: "Variant", value: "Standard" }] }],
      facts: { stock_nature: "one_of_a_kind", cod_eligible: true },
    })
    store.mockRejectedValueOnce(new FetchError("Not Found", "Not Found", 404))
    expect(await readPiece("hidden-piece")).toBeNull()
  })
})

describe("readNewest", () => {
  it("gives the shop's newest pieces, as many as asked, from the listing's first page", async () => {
    answers["/store/catalog"] = answer(["e", "d", "c", "b", "a"].map((handle) => card(handle)))

    expect((await readNewest(4)).map((piece) => piece.handle)).toEqual(["e", "d", "c", "b"])
    expect(store).toHaveBeenCalledExactlyOnceWith(CatalogResult, "/store/catalog", {})
    expect(cacheTag.mock.calls).toEqual([["catalog"]])
  })
})

describe("readItemTypes", () => {
  it("gives the whole stall's item types with pieces for sale, in the answer's order", async () => {
    // Most sold first is the backend's order, whatever each type's count says.
    const type = [typeValue("Hat", 1), typeValue("Saree", 17)]
    answers["/store/catalog"] = answer([card("a")], { facets: { craft: [], type, price: [] } })

    expect(await readItemTypes()).toEqual(type)
    // The stall with no filter: the shop's own first page, one cache entry.
    expect(store).toHaveBeenCalledExactlyOnceWith(CatalogResult, "/store/catalog", {})
    expect(cacheTag.mock.calls).toEqual([["catalog"]])
  })
})

describe("readMenuCrafts", () => {
  it("names each craft with pieces for sale, its district and its newest photograph, in the answer's order", async () => {
    const craft = [
      craftValue("sabai", 14, { images: [photo("basket"), photo("tray")] }),
      craftValue("kantha", 35, { images: [] }),
    ]
    answers["/store/catalog"] = answer([], { facets: { craft, type: [], price: [] } })

    expect(await readMenuCrafts()).toEqual([
      { handle: "sabai", name: "Sabai", district: "Jhargram", photo: photo("basket").url },
      { handle: "kantha", name: "Kantha", district: "Birbhum", photo: null },
    ])
    // The stall with no filter, the entry every page shares.
    expect(store).toHaveBeenCalledExactlyOnceWith(CatalogResult, "/store/catalog", {})
  })
})

// What a page can do without: the row of newest pieces, a craft's count, the rail's types and the
// menu's crafts. Each comes from the stall's first page, and a failure costs its own part alone.
describe("a part read from the stall", () => {
  const PARTS = [
    { label: "newest_pieces_unavailable", without: [], read: () => readNewest(4) },
    { label: "craft_count_unavailable", without: null, read: () => readCraftCount("dokra") },
    { label: "piece_count_unavailable", without: null, read: () => readPieceCount() },
    { label: "item_types_unavailable", without: [], read: () => readItemTypes() },
    { label: "menu_crafts_unavailable", without: [], read: () => readMenuCrafts() },
  ]

  it.each(PARTS)(
    "is left out when the stall can't be read, reported by its label alone: $label",
    async ({ label, without, read }) => {
      const down = new FetchError("Service Unavailable", "Service Unavailable", 503)
      store.mockRejectedValue(down)
      expect(await read()).toEqual(without)
      expect(reportFailure).toHaveBeenCalledExactlyOnceWith(label, down)
    }
  )

  it.each(PARTS)(
    "lets a prerender stop at the wait for the request, and reports no failure: $label",
    async ({ read }) => {
      const stopped = new Error("The prerender stopped")
      connection.mockRejectedValueOnce(stopped)
      await expect(read()).rejects.toBe(stopped)
      expect(reportFailure).not.toHaveBeenCalled()
    }
  )
})

describe("readAvailable", () => {
  const variant = { id: "variant_01", manage_inventory: true, allow_backorder: false }

  it("reads what the stall can sell of each variant at each request, with no cache", async () => {
    store.mockResolvedValue({
      products: [
        {
          variants: [
            { ...variant, inventory_quantity: 2 },
            { ...variant, id: "variant_02", manage_inventory: false, inventory_quantity: null },
          ],
        },
      ],
    } as never)

    const available = await readAvailable("sabai-basket")

    expect(available.get("variant_01")).toBe(2)
    expect(available.get("variant_02")).toBeNull()
    expect(cacheTag).not.toHaveBeenCalled()
    expect(connection.mock.invocationCallOrder[0]).toBeLessThan(
      store.mock.invocationCallOrder[0] ?? 0
    )
    const [, path, query, headers] = store.mock.calls[0] ?? []
    expect(path).toBe("/store/products")
    expect(query).toMatchObject({ handle: "sabai-basket", limit: 1 })
    // Medusa's guide: the count at the locations of the publishable key's sales channel.
    expect(query?.fields).toContain("+variants.inventory_quantity")
    expect(headers).toBeUndefined()
  })

  it("reads nothing for a handle of the wrong shape", async () => {
    expect((await readAvailable("no such/piece")).size).toBe(0)
    expect(store).not.toHaveBeenCalled()
  })

  it("reads for a visitor without a bag too, since the stock line is for every visitor", async () => {
    cartId.mockResolvedValueOnce(null)
    store.mockResolvedValue({
      products: [{ variants: [{ ...variant, inventory_quantity: 3 }] }],
    } as never)

    expect((await readAvailable("sabai-basket")).get("variant_01")).toBe(3)
  })

  it("reports a read that fails and gives no count, so the stall decides at the press", async () => {
    store.mockRejectedValue(new FetchError("Bad Gateway", "Bad Gateway", 502))

    expect((await readAvailable("sabai-basket")).size).toBe(0)
    expect(reportFailure).toHaveBeenCalledWith("stock_read_failed", expect.any(FetchError))
  })
})

describe("readStock", () => {
  const variant = { manage_inventory: true, allow_backorder: false }

  it("reads what the stall can sell of every line's variant in one read at each request", async () => {
    store.mockResolvedValue({
      variants: [
        { ...variant, id: "variant_01", inventory_quantity: 3 },
        { ...variant, id: "variant_02", inventory_quantity: 0 },
      ],
    } as never)

    const available = await readStock(["variant_01", "variant_02", "variant_03"])

    expect(available.get("variant_01")).toBe(3)
    expect(available.get("variant_02")).toBe(0)
    // A variant the answer leaves out has no count: the stall decides at the press.
    expect(available.has("variant_03")).toBe(false)
    expect(store).toHaveBeenCalledOnce()
    expect(cacheTag).not.toHaveBeenCalled()
    expect(connection.mock.invocationCallOrder[0]).toBeLessThan(
      store.mock.invocationCallOrder[0] ?? 0
    )
    const [, path, query, headers] = store.mock.calls[0] ?? []
    expect(path).toBe("/store/product-variants")
    expect(query).toMatchObject({ id: ["variant_01", "variant_02", "variant_03"], limit: 3 })
    // The count at the locations of the publishable key's sales channel, as readAvailable asks.
    expect(query?.fields).toContain("+inventory_quantity")
    expect(headers).toBeUndefined()
  })

  it("reads nothing for a bag with no variant to count", async () => {
    expect((await readStock([])).size).toBe(0)
    expect(store).not.toHaveBeenCalled()
  })

  it("reports a read that fails and gives no count, so the bag still opens", async () => {
    store.mockRejectedValue(new FetchError("Bad Gateway", "Bad Gateway", 502))

    expect((await readStock(["variant_01"])).size).toBe(0)
    expect(reportFailure).toHaveBeenCalledWith("stock_read_failed", expect.any(FetchError))
  })
})
