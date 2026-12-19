import { createServer, type Server } from "node:http"
import type { AddressInfo } from "node:net"

import { afterAll, afterEach, beforeAll, describe, expect, expectTypeOf, it, vi } from "vitest"
import { z } from "zod"

import type { StorePath } from "./request"

// The request wrapper (Issue 14): every Medusa read carries one deadline, set in one place, so a
// backend that accepts the connection and then stalls fails the page fast instead of holding it
// for undici's five-minute default. The wrapper hands the SDK an `AbortSignal.timeout` of the
// deadline. Vitest's fake timers don't move Node's own timeout signal, so the test puts a
// stand-in on the fake clock, and no case waits on real time (the old repo's Issue 622).

// The server-only package stops a Client Component from importing the server's modules. Next.js
// resolves it while it builds; a test has no Next.js, so the guard is empty here.
vi.mock("server-only", () => ({}))

// One backend for the file: it answers /store/storefront, and accepts every other read and never
// answers it.
const backend: { server: Server; url: string } = {} as never
let wrapper: typeof import("./request")

beforeAll(async () => {
  backend.server = createServer((request, response) => {
    if (!request.url?.startsWith("/store/storefront")) return
    response.setHeader("content-type", "application/json")
    response.end(JSON.stringify({ store: { name: "ArtisanKatha" } }))
  })
  await new Promise<void>((resolve) => backend.server.listen(0, "127.0.0.1", resolve))
  const { port } = backend.server.address() as AddressInfo
  backend.url = `http://127.0.0.1:${port}`

  vi.stubEnv("APP_ENV", "test")
  vi.stubEnv("MEDUSA_BACKEND_URL", backend.url)
  vi.stubEnv("MEDUSA_PUBLISHABLE_KEY", "pk_test0123456789")
  vi.stubEnv("REVALIDATE_SECRET", "test-revalidate-secret-0123456789abcdef")
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost:3000")
  vi.stubEnv("NEXT_PUBLIC_MEDIA_URL", "http://localhost:9000")
  // Loaded once, in a hook with a time of its own, so a slow first import can't fail a case.
  wrapper = await import("./request")
}, 30_000)

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

afterAll(async () => {
  vi.unstubAllEnvs()
  backend.server.closeAllConnections()
  await new Promise((resolve) => backend.server.close(resolve))
})

/** Node's `AbortSignal.timeout`, on Vitest's fake clock. */
function fakeTimeout(ms: number): AbortSignal {
  const controller = new AbortController()
  const reason = new DOMException("The operation was aborted due to timeout", "TimeoutError")
  setTimeout(() => controller.abort(reason), ms)
  return controller.signal
}

describe("readStore", () => {
  it("rejects a read against a stalled backend at the deadline, with the timeout named", async () => {
    const { READ_DEADLINE_MS, readStore, storePath } = wrapper
    vi.useFakeTimers({ toFake: ["setTimeout"] })
    const timeout = vi.spyOn(AbortSignal, "timeout").mockImplementation(fakeTimeout)

    const read = readStore(z.object({}), storePath`/store/stalled`)
    // What the read ended in, or "waiting". A rejection lands here, so none goes unhandled.
    const outcome = read.then(
      () => "answered",
      (error: unknown) => error
    )
    expect(timeout).toHaveBeenCalledWith(READ_DEADLINE_MS)
    expect(READ_DEADLINE_MS).toBe(10_000)

    await vi.advanceTimersByTimeAsync(READ_DEADLINE_MS - 1)
    expect(await Promise.race([outcome, "waiting"])).toBe("waiting")
    await vi.advanceTimersByTimeAsync(1)
    expect(await outcome).toMatchObject({ name: "TimeoutError" })
  })

  it("parses an answer with the schema it is given", async () => {
    const { readStore, storePath } = wrapper
    await expect(
      readStore(z.object({ store: z.object({ name: z.string() }) }), storePath`/store/storefront`)
    ).resolves.toEqual({ store: { name: "ArtisanKatha" } })
    await expect(
      readStore(z.object({ store: z.object({ id: z.string() }) }), storePath`/store/storefront`)
    ).rejects.toThrow()
  })
})

describe("storePath", () => {
  const cart = "cart_01KB2Z6X4Q8MJ3T5V7W9Y0A1C2"

  it("puts a Medusa id into the path as it is", () => {
    const { storePath } = wrapper
    expect(storePath`/store/carts/${cart}`).toBe(`/store/carts/${cart}`)
    expect(storePath`/store/regions`).toBe("/store/regions")
  })

  it("refuses any other text, which could change the route that the read asks", () => {
    const { storePath } = wrapper
    for (const text of ["..", "../admin", `${cart}?fields=*`, `${cart}/../..`, "", "CART_1"]) {
      expect(() => storePath`/store/carts/${text}`).toThrow("Medusa ids only")
    }
  })

  it("is the one way to make a path, since readStore takes no plain string", () => {
    expectTypeOf<string>().not.toExtend<StorePath>()
    expectTypeOf<StorePath>().toExtend<string>()
  })
})

describe("productPath", () => {
  it("puts a piece's handle into the catalogue's product route", () => {
    const { productPath } = wrapper
    expect(productPath("kantha-stole")).toBe("/store/catalog/products/kantha-stole")
  })

  it("refuses any text that isn't a handle, which could change the route that the read asks", () => {
    const { productPath } = wrapper
    for (const text of ["..", "../admin", "kantha?fields=*", "kantha/../..", "", "Kantha"]) {
      expect(() => productPath(text)).toThrow("a piece's handle only")
    }
  })
})

describe("pincodePath", () => {
  it("puts a PIN code into the delivery check's route", () => {
    const { pincodePath } = wrapper
    expect(pincodePath("700029")).toBe("/store/pincodes/700029")
  })

  it("refuses any text that isn't a PIN code, which could change the route that the read asks", () => {
    const { pincodePath } = wrapper
    for (const text of ["70002", "070029", "700029/..", "700029?mode=cod", " 700029", ""]) {
      expect(() => pincodePath(text)).toThrow("a PIN code only")
    }
  })
})

// The store's own (ADR 0145): an order link's token reaches the backend's path as it is, its shape
// checked, as an id's is.
describe("orderLinkPath", () => {
  const token = "eyJvIjoib3JkZXJfMDEiLCJzIjoidmlldyIsImUiOjF9.Zm9vYmFyLV9zaWduYXR1cmU"

  it("puts an order link's token into the order link's route, and its invoice's", () => {
    const { orderLinkPath } = wrapper
    expect(orderLinkPath(token)).toBe(`/store/order-links/${token}`)
    expect(orderLinkPath(token, "invoice")).toBe(`/store/order-links/${token}/invoice`)
  })

  it("refuses any text that isn't a token, which could change the route that the read asks", () => {
    const { orderLinkPath } = wrapper
    for (const text of ["..", "../admin", `${token}/..`, `${token}?x=1`, "a.b.c", "body.", ""]) {
      expect(() => orderLinkPath(text)).toThrow("an order link's token only")
    }
  })
})

describe("refusalCode", () => {
  it("reads a coded refusal back from the SDK error's status and message, and nothing from any other failure", async () => {
    const { refusalCode } = wrapper
    const { FetchError } = await import("@medusajs/js-sdk")
    const { customerMessage } = await import("@artisankatha/shared")

    expect(
      refusalCode(new FetchError(customerMessage("insufficient_inventory"), "Bad Request", 400))
    ).toBe("insufficient_inventory")
    expect(
      refusalCode(new FetchError(customerMessage("rate_limited"), "Too Many Requests", 429))
    ).toBe("rate_limited")
    // Medusa's own wording, a network failure and a thrown bug name no code.
    expect(
      refusalCode(new FetchError("Cart cart_1 is already completed", "Bad Request", 400))
    ).toBe(undefined)
    expect(refusalCode(new TypeError("fetch failed"))).toBeUndefined()
    expect(refusalCode(undefined)).toBeUndefined()
  })
})

describe("isRefusal", () => {
  it("tells Medusa's refusal, any 4xx, from a failure to answer", async () => {
    const { isRefusal } = wrapper
    const { FetchError } = await import("@medusajs/js-sdk")

    for (const status of [400, 401, 404, 429, 499]) {
      expect(isRefusal(new FetchError("Refused", "Refused", status))).toBe(true)
    }
    for (const failure of [
      new FetchError("Bad Gateway", "Bad Gateway", 502),
      new FetchError("Not Modified", "Not Modified", 304),
      new FetchError("fetch failed"),
      new DOMException("The operation timed out.", "TimeoutError"),
      new TypeError("fetch failed"),
    ]) {
      expect(isRefusal(failure)).toBe(false)
    }
  })
})
