import { FetchError } from "@medusajs/js-sdk"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { readSessionToken } from "@/lib/medusa/cookies"
import { readStore } from "@/lib/medusa/request"
import { medusa } from "@/lib/medusa/sdk"
import { reportFailure } from "@/lib/report"

import {
  isSignedIn,
  readAccountEmail,
  readAccountInvoice,
  readAccountOrders,
  readCustomer,
  readHeaderAccount,
} from "./account"

// The header's account (05 §7.22, 04 E.4.9; ADR-252, ADR-323): what the
// account link and the menu's account row show, read from the session
// cookie and, once a session is held, from the account's own customer read,
// which an account page in the same render shares, with the cookie and the
// Store read stubbed.
//
// The cases for the invoice's PDF, read for the order page's Download invoice (ADR 0140), are the
// store's.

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

// The server-only guard is empty here, as in the wrapper's own test.
vi.mock("server-only", () => ({}))
vi.mock("@/lib/medusa/cookies", () => ({ readSessionToken: vi.fn() }))
vi.mock("@/lib/medusa/request", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/medusa/request")>()),
  readStore: vi.fn(),
}))
vi.mock("@/lib/report", () => ({ reportFailure: vi.fn() }))
vi.mock("@/lib/medusa/sdk", () => ({ medusa: vi.fn() }))

const session = vi.mocked(readSessionToken)
const store = vi.mocked(readStore)

const signedIn = "header.payload.signature"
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
      { authorization: "Bearer header.payload.signature" }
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
    const [header, page] = await Promise.all([readHeaderAccount(), readCustomer()])
    expect(header).toEqual({ initial: "A", firstName: "Asha" })
    expect(page?.name).toBe("Asha Das")
    expect(store).toHaveBeenCalledTimes(1)
  })
})

// The store's own (ADR 0139): an order's page names the account's address from the header's read.
describe("readAccountEmail", () => {
  it("answers the account's address from the read the header shares, and none signed out", async () => {
    expect(await readAccountEmail()).toBeNull()
    newRender()
    session.mockResolvedValue(signedIn)
    store.mockResolvedValue(customer("Asha"))
    const [header, email] = await Promise.all([readHeaderAccount(), readAccountEmail()])
    expect(header).toEqual({ initial: "A", firstName: "Asha" })
    expect(email).toBe("asha@example.in")
    expect(store).toHaveBeenCalledTimes(1)
  })

  it("answers none when the read fails, which is reported once in a render whichever asks first", async () => {
    session.mockResolvedValue(signedIn)
    const down = new FetchError("Service Unavailable", "Service Unavailable", 503)
    store.mockRejectedValue(down)
    expect(await readAccountEmail()).toBeNull()
    expect(await readHeaderAccount()).toEqual({ initial: null, firstName: null })
    expect(reportFailure).toHaveBeenCalledExactlyOnceWith("account_read_failed", down)
  })

  it("lets a render Next.js stops go on, unreported", async () => {
    session.mockResolvedValue(signedIn)
    // What cookies() rejects with once a prerender of the static shell is over.
    const stopped = Object.assign(new Error("prerender complete"), {
      digest: "HANGING_PROMISE_REJECTION",
    })
    store.mockRejectedValue(stopped)
    await expect(readAccountEmail()).rejects.toBe(stopped)
    expect(reportFailure).not.toHaveBeenCalled()
  })
})

describe("isSignedIn", () => {
  it("is no for a visitor without a session, with no backend read", async () => {
    expect(await isSignedIn()).toBe(false)
    expect(store).not.toHaveBeenCalled()
  })

  it("is yes once the backend names the session's customer", async () => {
    session.mockResolvedValue(signedIn)
    store.mockResolvedValue(customer("Asha"))
    expect(await isSignedIn()).toBe(true)
  })

  it("is no once the backend refuses the session", async () => {
    session.mockResolvedValue(signedIn)
    store.mockRejectedValue(new FetchError("Unauthorized", "Unauthorized", 401))
    expect(await isSignedIn()).toBe(false)
  })

  it("is no when the read fails otherwise, so the forms stay in reach", async () => {
    session.mockResolvedValue(signedIn)
    store.mockRejectedValue(new FetchError("Service Unavailable", "Service Unavailable", 503))
    expect(await isSignedIn()).toBe(false)
  })
})

// The store's own (ADR 0194).
describe("readAccountOrders", () => {
  it("hands on the orders of the page that can't be shown, and names none while there are none", async () => {
    const shopper = { token: signedIn, customerId: "cus_1" }
    const unread = [{ id: "order_02", display_id: 1043 }]
    store.mockResolvedValueOnce({ orders: [], has_older: true, unread })
    expect(await readAccountOrders(shopper, 2)).toEqual({
      ...{ orders: [], hasOlder: true, unread },
    })

    store.mockResolvedValueOnce({ orders: [], has_older: false })
    expect(await readAccountOrders(shopper, 1)).toEqual({
      ...{ orders: [], hasOlder: false },
    })
  })
})

describe("readAccountInvoice", () => {
  const ORDER = "order_01KCQ8ZK4Y3M2N6P7R9S0T1V2W"
  const as = { token: "customer-token", customerId: "cus_01" }
  const fetch = vi.fn()
  beforeEach(() => vi.mocked(medusa).mockReturnValue({ client: { fetch } } as never))

  it("asks for the order's invoice as a PDF with the session's token, within the reads' deadline, and hands the answer on unread", async () => {
    const pdf = new Response("%PDF-1.7 invoice", { headers: { "content-type": "application/pdf" } })
    fetch.mockResolvedValue(pdf)
    expect(await readAccountInvoice(as, ORDER)).toBe(pdf)
    expect(fetch).toHaveBeenCalledWith(`/store/customers/me/orders/${ORDER}/invoice`, {
      headers: { authorization: "Bearer customer-token", accept: "application/pdf" },
      signal: expect.any(AbortSignal),
    })
    expect(pdf.bodyUsed).toBe(false)
  })

  it("reads none for whatever the backend refuses: no invoice yet, another account's order, a session it no longer takes", async () => {
    for (const status of [404, 401, 403, 429]) {
      fetch.mockRejectedValueOnce(new FetchError("Refused", "Refused", status))
      expect(await readAccountInvoice(as, ORDER)).toBeNull()
    }
  })

  it("lets a backend that fails, or doesn't answer in time, throw", async () => {
    const failures = [
      new FetchError("Bad Gateway", "Bad Gateway", 502),
      new DOMException("The operation timed out.", "TimeoutError"),
    ]
    for (const failure of failures) {
      fetch.mockRejectedValueOnce(failure)
      await expect(readAccountInvoice(as, ORDER)).rejects.toBe(failure)
    }
  })

  it("asks nothing for an id that names none of the account's orders", async () => {
    for (const id of ["../../admin", "order_1", "pa_01KCQ8ZK4Y3M2N6P7R9S0T1V2W"]) {
      expect(await readAccountInvoice(as, id)).toBeNull()
    }
    expect(fetch).not.toHaveBeenCalled()
  })
})
