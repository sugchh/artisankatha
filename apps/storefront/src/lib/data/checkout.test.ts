import { FetchError } from "@medusajs/js-sdk"
import { headers } from "next/headers"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { readCustomer } from "@/lib/data/account"
import { openCart } from "@/lib/data/bag"

import { readCheckout } from "./checkout"

// The store's own (ADR 0196): who has the store look whether the bag is paid for already, with the
// account's reads and the bag's stubbed. What comes of the look is the browser's case, confirming.spec.ts.

vi.mock("server-only", () => ({}))
vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }))
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }))
vi.mock("@/lib/data/account", () => ({
  readCustomer: vi.fn(async () => ({ id: "cus_1" })),
  readSavedAddresses: vi.fn(async () => []),
}))
vi.mock("@/lib/data/bag", () => ({ openCart: vi.fn() }))
vi.mock("@/lib/data/bag-lines", () => ({}))
vi.mock("@/lib/data/pieces", () => ({}))

const ATTEMPT_ID = "pa_01JDRYAZQ4H5NB6V2W3X4Y5Z6B"
/** A request that posts a form, as a press of Pay is, also while its page is drawn again. */
const aPress = () =>
  vi.mocked(headers).mockResolvedValue(new Headers({ "next-action": "a" }) as never)
/** Whether the last read of the bag asked for its payment. */
const asked = () => vi.mocked(openCart).mock.lastCall![1]

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(headers).mockResolvedValue(new Headers() as never)
  vi.mocked(openCart).mockResolvedValue({ cart: null, paidAttempt: ATTEMPT_ID })
})

describe("readCheckout", () => {
  it("asks for the bag's payment as the page opens and at a press, and names its attempt", async () => {
    expect(await readCheckout("today")).toMatchObject({ bag: null, paidAttempt: ATTEMPT_ID })
    expect(asked()).toEqual({ payment: true })

    aPress()
    expect(await readCheckout("press")).toMatchObject({ paidAttempt: ATTEMPT_ID })
    expect(asked()).toEqual({ payment: true })
  })

  it("doesn't ask a second time while the page is drawn again after a press", async () => {
    aPress()
    await readCheckout("today")
    expect(asked()).toEqual({ payment: false })
  })

  it("is nobody's without a customer", async () => {
    vi.mocked(readCustomer).mockResolvedValueOnce(null)
    expect(await readCheckout("today")).toBeNull()
  })

  it("is nobody's once the session is over, whose bag Medusa refuses too", async () => {
    vi.mocked(readCustomer).mockResolvedValue(null)
    vi.mocked(openCart).mockRejectedValueOnce(new FetchError("Unauthorized", "Unauthorized", 401))
    expect(await readCheckout("today")).toBeNull()
    vi.mocked(openCart).mockRejectedValueOnce(new TypeError("fetch failed"))
    await expect(readCheckout("today")).rejects.toThrow("fetch failed")
  })
})
