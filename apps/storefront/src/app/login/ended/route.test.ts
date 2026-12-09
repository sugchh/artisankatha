import { FetchError } from "@medusajs/js-sdk"
import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { readSession } from "@/lib/data/session"
import { clearSessionToken } from "@/lib/medusa/cookies"
import { readStore } from "@/lib/medusa/request"

import { GET } from "./route"

// Where a page that needs the shopper sends a session Medusa refused (ADR 0094). The old
// route.test.ts comes whole, with three lines that pinned the old store's code: the read's headers
// go as the wrapper's fourth argument itself (ADR 0034), Sign in says the session ended once the
// cookie is dropped, and Sign in's path leaves the account out, as the store's other paths do.
// The store's own cases follow each answer through: a session Medusa still takes goes back to the
// page, which the old store sent to Sign in.

// The server-only guard is empty here, as in the wrapper's own test.
vi.mock("server-only", () => ({}))
vi.mock("@/lib/data/session", () => ({
  readSession: vi.fn(),
  bearer: ({ token }: { token: string }) => ({ authorization: `Bearer ${token}` }),
}))
vi.mock("@/lib/medusa/cookies", () => ({ clearSessionToken: vi.fn() }))
vi.mock("@/lib/medusa/request", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/medusa/request")>()),
  readStore: vi.fn(),
}))

const get = (query = "") =>
  GET(new NextRequest(`http://storefront.localhost:8080/login/ended${query}`))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(readSession).mockResolvedValue({ token: "customer-token", customerId: "cus_01" })
})

describe("GET /login/ended", () => {
  it("clears a session the backend refuses and goes to Sign in, coming back to the page", async () => {
    vi.mocked(readStore).mockRejectedValueOnce(new FetchError("Unauthorized", "", 401))

    const response = await get("?next=%2Faccount%2Forders%2Forder_01")

    expect(readStore).toHaveBeenCalledWith(expect.anything(), "/store/customers/me", undefined, {
      authorization: "Bearer customer-token",
    })
    expect(clearSessionToken).toHaveBeenCalledTimes(1)
    expect(response.status).toBe(303)
    expect(response.headers.get("location")).toBe(
      "/login?session=ended&next=%2Faccount%2Forders%2Forder_01"
    )
  })

  it("keeps a session the backend still takes, or cannot be asked about", async () => {
    vi.mocked(readStore).mockResolvedValueOnce({})
    await get()
    vi.mocked(readStore).mockRejectedValueOnce(new Error("backend down"))
    const response = await get("?next=https%3A%2F%2Fevil.example")

    expect(clearSessionToken).not.toHaveBeenCalled()
    expect(response.headers.get("location")).toBe("/login")
  })
})

describe("GET /login/ended, the store's own", () => {
  const SESSION = { token: "customer-token", customerId: "cus_01" }
  const cases = [
    [
      "sends a visitor with no session to Sign in, asking Medusa nothing",
      null,
      null,
      false,
      "/login?next=%2Fcheckout",
    ],
    ["sends a session Medusa still takes back to the page", SESSION, "takes", false, "/checkout"],
    [
      "drops a session Medusa refuses, and Sign in says so",
      SESSION,
      "refuses",
      true,
      "/login?session=ended&next=%2Fcheckout",
    ],
    [
      "keeps a session Medusa doesn't answer for, and goes to Sign in",
      SESSION,
      "silent",
      false,
      "/login?next=%2Fcheckout",
    ],
  ] as const

  it.each(cases)("%s", async (_name, session, medusa, dropped, location) => {
    vi.mocked(readSession).mockResolvedValue(session)
    if (medusa === "takes") vi.mocked(readStore).mockResolvedValueOnce({})
    if (medusa === "refuses") {
      vi.mocked(readStore).mockRejectedValueOnce(new FetchError("Unauthorized", "", 401))
    }
    if (medusa === "silent") {
      vi.mocked(readStore).mockRejectedValueOnce(new DOMException("timed out", "TimeoutError"))
    }

    const response = await get("?next=%2Fcheckout")

    expect(readStore).toHaveBeenCalledTimes(session ? 1 : 0)
    expect(clearSessionToken).toHaveBeenCalledTimes(dropped ? 1 : 0)
    expect(response.status).toBe(303)
    expect(response.headers.get("location")).toBe(location)
    expect(response.headers.get("cache-control")).toBe("no-store")
  })
})
