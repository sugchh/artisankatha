import { createServer, type Server } from "node:http"
import type { AddressInfo } from "node:net"

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import { z } from "zod"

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
    const { READ_DEADLINE_MS, readStore } = wrapper
    vi.useFakeTimers({ toFake: ["setTimeout"] })
    const timeout = vi.spyOn(AbortSignal, "timeout").mockImplementation(fakeTimeout)

    const read = readStore(z.object({}), "/store/stalled")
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
    const { readStore } = wrapper
    await expect(
      readStore(z.object({ store: z.object({ name: z.string() }) }), "/store/storefront")
    ).resolves.toEqual({ store: { name: "ArtisanKatha" } })
    await expect(
      readStore(z.object({ store: z.object({ id: z.string() }) }), "/store/storefront")
    ).rejects.toThrow()
  })
})

describe("refusalCode", () => {
  it.skip("slice 48: reads a coded refusal back from the SDK error's status and message, and nothing from any other failure", async () => {
    // @ts-expect-error slice 48: the shared refusal codes come with add to bag made right
    const { refusalCode } = wrapper
    const { FetchError } = await import("@medusajs/js-sdk")
    // @ts-expect-error slice 48: the shared refusal codes come with add to bag made right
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
