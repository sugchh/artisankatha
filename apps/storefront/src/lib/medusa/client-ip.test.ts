import { FetchError } from "@medusajs/js-sdk"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { EDGE_IP_HEADER, clientIpHeaders, isNotFound, isRateLimited } from "./request"

// The shopper's address on a call made for one shopper (ADR 0091): the edge's
// header forwarded under the backend's name, `unknown` without one or with a
// value that is no address; and the two answers a call tells apart by
// status. The old file comes whole.

// The request wrapper is server-only in this store, so the test stands in for that import, as
// ADR 0089 does for Register's action test.
vi.mock("server-only", () => ({}))
const edge = vi.hoisted(() => ({ value: undefined as string | undefined }))
vi.mock("next/headers", () => ({
  headers: async () =>
    new Headers(edge.value === undefined ? {} : { [EDGE_IP_HEADER]: edge.value }),
}))

beforeEach(() => {
  edge.value = undefined
})

describe("clientIpHeaders", () => {
  it("forwards the edge's address under x-ak-client-ip", async () => {
    edge.value = " 203.0.113.9 "
    expect(await clientIpHeaders()).toEqual({ "x-ak-client-ip": "203.0.113.9" })
    edge.value = "2401:4900:1c01::2"
    expect(await clientIpHeaders()).toEqual({ "x-ak-client-ip": "2401:4900:1c01::2" })
  })

  it("sends unknown without an edge, or with a value that is no address", async () => {
    expect(await clientIpHeaders()).toEqual({ "x-ak-client-ip": "unknown" })
    edge.value = "not-an-address"
    expect(await clientIpHeaders()).toEqual({ "x-ak-client-ip": "unknown" })
  })
})

describe("isNotFound and isRateLimited", () => {
  it("read the SDK's status, and nothing from any other error", () => {
    expect(isNotFound(new FetchError("No such piece", "Not Found", 404))).toBe(true)
    expect(isNotFound(new FetchError("Too many", "Too Many Requests", 429))).toBe(false)
    expect(isRateLimited(new FetchError("Too many", "Too Many Requests", 429))).toBe(true)
    expect(isRateLimited(new FetchError("No such piece", "Not Found", 404))).toBe(false)
    expect(isNotFound(new Error("404"))).toBe(false)
    expect(isRateLimited(undefined)).toBe(false)
  })
})
