import { beforeEach, describe, expect, it, vi } from "vitest"

import { readStore } from "@/lib/medusa/request"

import { readCategory, readFirstCategory } from "./category"

// The kinds of piece are Medusa's product categories, read through its own list route and kept in
// Next.js's cache (ADR 0055). "use cache" does nothing under Vitest, so these cases read the calls
// that name the tag and the lifetime, with the Store API read stubbed.

const { cacheLife, cacheTag, connection } = vi.hoisted(() => ({
  cacheLife: vi.fn(),
  cacheTag: vi.fn(),
  connection: vi.fn(async () => {}),
}))
vi.mock("next/cache", () => ({ cacheLife, cacheTag }))
vi.mock("next/server", () => ({ connection }))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/medusa/request", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/medusa/request")>()),
  readStore: vi.fn(),
}))

const store = vi.mocked(readStore)

beforeEach(() => {
  vi.clearAllMocks()
  store.mockResolvedValue({
    product_categories: [
      { name: "Textiles", handle: "textiles", description: "Stoles, sarees and quilts." },
      { name: "Art", handle: "art", description: "" },
    ],
  } as never)
})

describe("readCategory", () => {
  it("finds a category by its handle, with its name and the operator's description", async () => {
    expect(await readCategory("textiles")).toEqual({
      name: "Textiles",
      handle: "textiles",
      description: "Stoles, sarees and quilts.",
    })
  })

  it("reads a description the operator left empty as none", async () => {
    expect(await readCategory("art")).toMatchObject({ name: "Art", description: null })
  })

  it("answers null for a handle Medusa lists no category under", async () => {
    expect(await readCategory("no-such-category")).toBeNull()
  })

  it("reads nothing for a handle of the wrong shape", async () => {
    expect(await readCategory("Textiles?sort=price")).toBeNull()
    expect(store).not.toHaveBeenCalled()
  })

  it("asks Medusa's own list for three fields, and keeps it an hour under the catalogue's tag", async () => {
    await readCategory("textiles")

    expect(store).toHaveBeenCalledOnce()
    expect(store.mock.calls[0]?.[1]).toBe("/store/product-categories")
    expect(store.mock.calls[0]?.[2]).toMatchObject({ fields: "name,handle,description" })
    expect(cacheTag.mock.calls).toEqual([["catalog"]])
    expect(cacheLife.mock.calls).toEqual([["hours"]])
  })

  it("waits for the request before the cached read, and sends nothing of a shopper's", async () => {
    await readCategory("textiles")

    expect(connection.mock.invocationCallOrder[0]).toBeLessThan(
      store.mock.invocationCallOrder[0] ?? 0
    )
    expect(store.mock.calls[0]?.[3]).toBeUndefined()
  })
})

describe("readFirstCategory", () => {
  it("finds the first of a piece's categories that Medusa's list shows, past one it keeps internal", async () => {
    // "staff-picks" stands for a category the operator keeps internal: Medusa's list leaves it out.
    expect(await readFirstCategory(["staff-picks", "art", "textiles"])).toMatchObject({
      name: "Art",
      handle: "art",
    })
  })

  it("answers null for a piece with no category a shopper may see", async () => {
    expect(await readFirstCategory(["staff-picks"])).toBeNull()
    expect(await readFirstCategory([])).toBeNull()
  })

  it("reads the one cached list, after the request", async () => {
    await readFirstCategory(["art"])

    expect(store).toHaveBeenCalledOnce()
    expect(cacheTag.mock.calls).toEqual([["catalog"]])
    expect(connection.mock.invocationCallOrder[0]).toBeLessThan(
      store.mock.invocationCallOrder[0] ?? 0
    )
  })
})
