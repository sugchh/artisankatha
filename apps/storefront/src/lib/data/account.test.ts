import { FetchError } from "@medusajs/js-sdk"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { readSession } from "@/lib/data/session"
import { readStore } from "@/lib/medusa/request"
import { reportFailure } from "@/lib/report"

import { readAccount, readForAccount, readHeaderAccount } from "./account"

// The header's account (05 §7.22, 04 E.4.9; ADR-252, ADR-323): what the
// account link and the menu's account row show, read from the session
// cookie and, once a session is held, from the account's own customer read,
// which an account page in the same render shares, with the cookie and the
// Store read stubbed.

// React's request cache keeps a call's answer for the rest of one server
// render and only inside one, so it stands here as a memo by the first
// argument, emptied for each render a test starts.
const renders = vi.hoisted(() => new Set<Map<unknown, unknown>>())
vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  cache: <A, R>(read: (arg: A) => R) => {
    const memo = new Map<A, R>()
    renders.add(memo as Map<unknown, unknown>)
    return (arg: A) => {
      if (!memo.has(arg)) memo.set(arg, read(arg))
      return memo.get(arg)!
    }
  },
}))
const newRender = () => renders.forEach((memo) => memo.clear())

vi.mock("@/lib/data/session", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/data/session")>()),
  readSession: vi.fn(),
}))
vi.mock("@/lib/medusa/request", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/medusa/request")>()),
  readStore: vi.fn(),
}))
vi.mock("@/lib/report", () => ({ reportFailure: vi.fn() }))

const session = vi.mocked(readSession)
const store = vi.mocked(readStore)

const signedIn = { token: "header.payload.signature", customerId: "cus_01" }
const customer = (first_name: string | null) => ({
  customer: { email: "asha@example.in", first_name, last_name: "Das", phone: null, addresses: [] },
})

beforeEach(() => {
  vi.clearAllMocks()
  newRender()
  session.mockResolvedValue(null)
})

describe("readHeaderAccount", () => {
  it("is signed out, with no backend read, for a visitor without a session", async () => {
    expect(await readHeaderAccount()).toBeNull()
    expect(store).not.toHaveBeenCalled()
  })

  it("reads the account with the session's token and shows its first name's initial, capitalised, and the name as written", async () => {
    session.mockResolvedValue(signedIn)
    store.mockResolvedValue(customer("asha"))
    expect(await readHeaderAccount()).toEqual({ initial: "A", firstName: "asha" })
    expect(store).toHaveBeenCalledTimes(1)
    expect(store).toHaveBeenCalledWith(
      expect.anything(),
      "/store/customers/me",
      expect.anything(),
      { headers: { authorization: "Bearer header.payload.signature" } }
    )
  })

  it("takes a name's first letter whole, as a reader sees it, in any script", async () => {
    session.mockResolvedValue(signedIn)
    store.mockResolvedValue(customer("सुनीता"))
    expect(await readHeaderAccount()).toEqual({ initial: "सु", firstName: "सुनीता" })
    newRender()
    store.mockResolvedValue(customer("  riya "))
    expect(await readHeaderAccount()).toEqual({ initial: "R", firstName: "riya" })
  })

  it("is signed in with no initial and no name for an account that has no first name", async () => {
    session.mockResolvedValue(signedIn)
    for (const none of [null, "", "   "]) {
      newRender()
      store.mockResolvedValue(customer(none))
      expect(await readHeaderAccount()).toEqual({ initial: null, firstName: null })
    }
  })

  it("is signed out once the backend refuses the session, and reports nothing", async () => {
    // Revoked by a password reset or an erasure: the token still reads as a
    // session, and only the backend knows it is spent.
    session.mockResolvedValue(signedIn)
    store.mockRejectedValue(new FetchError("Unauthorized", "Unauthorized", 401))
    expect(await readHeaderAccount()).toBeNull()
    expect(reportFailure).not.toHaveBeenCalled()
  })

  it("is signed in with no initial when the read fails otherwise, reported by its label alone", async () => {
    session.mockResolvedValue(signedIn)
    const down = new FetchError("Service Unavailable", "Service Unavailable", 503)
    store.mockRejectedValue(down)
    expect(await readHeaderAccount()).toEqual({ initial: null, firstName: null })
    expect(reportFailure).toHaveBeenCalledExactlyOnceWith("account_read_failed", down)
  })

  it("is read once in a render by the header's link and the menu's row, a failure reported once", async () => {
    session.mockResolvedValue(signedIn)
    const down = new FetchError("Service Unavailable", "Service Unavailable", 503)
    store.mockRejectedValue(down)
    const [link, row] = await Promise.all([readHeaderAccount(), readHeaderAccount()])
    expect(row).toEqual(link)
    expect(store).toHaveBeenCalledTimes(1)
    expect(reportFailure).toHaveBeenCalledTimes(1)
  })

  it("shares one customer read with an account page in the same render", async () => {
    session.mockResolvedValue(signedIn)
    store.mockResolvedValue(customer("Asha"))
    const [header, page] = await Promise.all([
      readHeaderAccount(),
      readForAccount("/account/details", readAccount),
    ])
    expect(header).toEqual({ initial: "A", firstName: "Asha" })
    expect(page.name).toBe("Asha Das")
    expect(store).toHaveBeenCalledTimes(1)
  })
})
