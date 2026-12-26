import { FetchError } from "@medusajs/js-sdk"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { sessionHeaders } from "@/lib/data/session"
import { reportFailure } from "@/lib/report"

import { readOnlineClosed } from "./online-payment"

// What the checkout reads of paying online before a press (ADRs 0195 and 0204), from what the store
// answers: a limit of a day, the pause after three unpaid holds in an hour, or a payment that is open.

const client = vi.hoisted(() => ({ fetch: vi.fn() }))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/medusa/sdk", () => ({ medusa: () => ({ client }) }))
vi.mock("@/lib/data/session", () => ({ sessionHeaders: vi.fn() }))
vi.mock("@/lib/report", () => ({ reportFailure: vi.fn() }))

const day = { reason: "unpaid_limit", opens_at: "2026-12-26T03:30:00.000Z" }
const pause = { reason: "holds_an_hour", opens_at: "2026-12-25T14:35:00.000Z" }
const open_payment = { ends_at: "2026-12-25T14:28:00.000Z" }

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(sessionHeaders).mockResolvedValue({ authorization: "Bearer a-token" })
})

describe("readOnlineClosed", () => {
  it("answers a day's limit, or the hour's pause while no payment is open", async () => {
    client.fetch.mockResolvedValueOnce({ closed: day, press: day, open_payment: null })
    expect(await readOnlineClosed()).toEqual(day)
    client.fetch.mockResolvedValueOnce({ closed: null, press: pause, open_payment: null })
    expect(await readOnlineClosed()).toEqual(pause)
    client.fetch.mockResolvedValueOnce({ closed: null, press: null, open_payment: null })
    expect(await readOnlineClosed()).toBeNull()
  })

  it("names a payment that is open instead, since this bag's own press may answer it", async () => {
    for (const press of [null, pause, day]) {
      client.fetch.mockResolvedValueOnce({ closed: null, press, open_payment })
      expect(await readOnlineClosed()).toEqual({ reason: "payment_open" })
    }
  })

  it("closes nothing for the pause while the backend doesn't say whether a payment is open", async () => {
    client.fetch.mockResolvedValueOnce({ closed: null, press: pause })
    expect(await readOnlineClosed()).toBeNull()
  })

  it("closes nothing when nobody answers, and tells the operator but for a session that ended", async () => {
    client.fetch.mockRejectedValueOnce(new Error("no answer"))
    expect(await readOnlineClosed()).toBeNull()
    expect(reportFailure).toHaveBeenCalledTimes(1)
    client.fetch.mockRejectedValueOnce(new FetchError("Unauthorized", "Unauthorized", 401))
    expect(await readOnlineClosed()).toBeNull()
    expect(reportFailure).toHaveBeenCalledTimes(1)
  })
})
