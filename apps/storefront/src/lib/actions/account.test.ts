import { FetchError } from "@medusajs/js-sdk"
import { refresh } from "next/cache"
import { redirect } from "next/navigation"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { readForAccount } from "@/lib/data/account"
import { medusa } from "@/lib/medusa/sdk"
import { reportFailure } from "@/lib/report"

import { saveDetails } from "./account"

// Details' save (04 TMA.5, E.4.9; ADR-226, ADR-230, ADR-232) with the
// account's reader and the SDK stubbed: the name and the optional mobile
// number written through Medusa's own customer update with nothing else in
// its body, never metadata; an empty last name or number cleared; a refused
// field written nowhere; every answer back on Details by its key; and a
// saved name refreshing the whole page, so the header's initial follows it
// (ADR-252).
//
// The old file comes whole (ADR 0136), its SDK lib/medusa/sdk's medusa(). The store's own case
// refuses a name with a hidden character in the shared rule's words.

// The action reads Medusa's refusals through the request wrapper, which is server-only.
vi.mock("server-only", () => ({}))

vi.mock("next/cache", () => ({ refresh: vi.fn() }))
vi.mock("next/navigation", () => ({
  redirect: vi.fn((path: string) => {
    throw new Error(`REDIRECT ${path}`)
  }),
}))
vi.mock("@/lib/data/account", () => ({ readForAccount: vi.fn() }))
vi.mock("@/lib/medusa/cookies", () => ({ clearSession: vi.fn() }))
vi.mock("@/lib/medusa/sdk", () => ({ medusa: vi.fn() }))
vi.mock("@/lib/report", () => ({ reportFailure: vi.fn() }))

const session = { token: "jwt.customer", customerId: "cus_1" }
const sdk = { store: { customer: { update: vi.fn() } } }

const form = (fields: Record<string, string>) => {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) data.set(name, value)
  return data
}

const filled = (over: Record<string, string> = {}) =>
  form({ first_name: " Priya ", last_name: "Sen", phone: "98300 12345", ...over })

/** The path an action redirected to. */
async function redirectOf(action: Promise<unknown>): Promise<string> {
  await expect(action).rejects.toThrow(/^REDIRECT /)
  return String(vi.mocked(redirect).mock.calls.at(-1)?.[0])
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(medusa).mockReturnValue(sdk as never)
  vi.mocked(readForAccount).mockImplementation(async (_here, read) => read(session))
})

describe("saveDetails", () => {
  it("saves the name and the mobile number through the customer update, with nothing else in the body", async () => {
    expect(await redirectOf(saveDetails(filled()))).toBe("/account/details?details=saved")

    expect(readForAccount).toHaveBeenCalledWith("/account/details", expect.any(Function))
    expect(sdk.store.customer.update).toHaveBeenCalledWith(
      { first_name: "Priya", last_name: "Sen", phone: "+919830012345" },
      { fields: "id" },
      { authorization: "Bearer jwt.customer" }
    )
    const [body] = sdk.store.customer.update.mock.calls[0]!
    expect(body).not.toHaveProperty("metadata")
  })

  it("refreshes the whole page once saved, so the header's initial follows the new first name", async () => {
    // A redirect alone renders the page again under a header the router
    // keeps; the session cookie does not change, so nothing else asks for it.
    await redirectOf(saveDetails(filled()))
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(vi.mocked(refresh).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(redirect).mock.invocationCallOrder[0]!
    )
  })

  it("clears the last name and the mobile number when their fields are left empty", async () => {
    await redirectOf(saveDetails(filled({ last_name: " ", phone: " ", metadata: "{}" })))

    expect(sdk.store.customer.update).toHaveBeenCalledWith(
      { first_name: "Priya", last_name: null, phone: null },
      { fields: "id" },
      { authorization: "Bearer jwt.customer" }
    )
  })

  it("refuses a missing or overlong name, or a number that is no Indian mobile, before any call", async () => {
    expect(await redirectOf(saveDetails(filled({ first_name: "" })))).toBe(
      "/account/details?details=first_name"
    )
    expect(await redirectOf(saveDetails(filled({ first_name: "x".repeat(61) })))).toBe(
      "/account/details?details=first_name_long"
    )
    expect(await redirectOf(saveDetails(filled({ last_name: "x".repeat(61) })))).toBe(
      "/account/details?details=last_name_long"
    )
    expect(await redirectOf(saveDetails(filled({ phone: "12345" })))).toBe(
      "/account/details?details=phone"
    )
    expect(sdk.store.customer.update).not.toHaveBeenCalled()
  })

  it("reports a save Medusa failed and says so, but leaves an ended session to the account's reader", async () => {
    const failure = new Error("backend down")
    sdk.store.customer.update.mockRejectedValueOnce(failure)
    expect(await redirectOf(saveDetails(filled()))).toBe("/account/details?details=failed")
    expect(reportFailure).toHaveBeenCalledWith("details_save_failed", failure)
    expect(refresh).not.toHaveBeenCalled()

    const ended = new FetchError("Unauthorized", "", 401)
    sdk.store.customer.update.mockRejectedValueOnce(ended)
    await expect(saveDetails(filled())).rejects.toBe(ended)
  })
})

describe("saveDetails, the store's own", () => {
  it("refuses a name with a hidden character under that name, before any call", async () => {
    expect(await redirectOf(saveDetails(filled({ first_name: "Pri\tya" })))).toBe(
      "/account/details?details=first_name_hidden"
    )
    expect(await redirectOf(saveDetails(filled({ last_name: "Se\u0000n" })))).toBe(
      "/account/details?details=last_name_hidden"
    )
    expect(sdk.store.customer.update).not.toHaveBeenCalled()
  })
})
