import { beforeEach, describe, expect, it, vi } from "vitest"

import { readStore } from "@/lib/medusa/request"

import { listPieces, readPiece, regionId } from "./pieces"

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
      (path === "/store/regions" ? { regions: [{ id: REGION }] } : { products: [] }) as never
  )
})

describe("the catalogue's reads", () => {
  it("keep the newest pieces for an hour under the catalogue's tag, and the region under the settings'", async () => {
    await listPieces(6)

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
    await listPieces(6)

    expect(connection.mock.invocationCallOrder[0]).toBeLessThan(
      store.mock.invocationCallOrder[0] ?? 0
    )
  })

  it("send no shopper's token or cart id, so every shopper can share an entry", async () => {
    await Promise.all([listPieces(6), readPiece("sabai-basket"), regionId()])

    expect(store).toHaveBeenCalled()
    for (const call of store.mock.calls) expect(call[3]).toBeUndefined()
  })
})
