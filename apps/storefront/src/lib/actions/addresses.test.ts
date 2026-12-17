import { FetchError } from "@medusajs/js-sdk"
import { redirect } from "next/navigation"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { readAccount, readForAccount, type Account } from "@/lib/data/account"
import { readPincode } from "@/lib/data/pincode"
import { medusa } from "@/lib/medusa/sdk"

import { deleteAddress, lookupAddressPin, makeDefaultAddress, saveAddress } from "./addresses"

// The Addresses page's server actions (04 TMA.4, E.4.9, C.9; ADR-226) with
// the account's readers and the SDK stubbed: an address parsed by the shared
// schema before Medusa's own customer address routes are called, nothing
// written for a refused one, the account's first address its default, the
// box making another the default, an edit sent to its own address, Make
// default and Delete on Medusa's routes, each back on the Addresses page, and
// the PIN lookup that fills the state and the city without a bag.
//
// The old file, with the new repo's names (ADR 0136): its SDK is `medusa`, and its PIN code route
// is asked about no piece and no bag. The backend takes an address only whole (ADR 0099), so Make
// default, and Delete's next default, send the whole address.

vi.mock("server-only", () => ({}))
vi.mock("next/navigation", () => ({
  redirect: vi.fn((path: string) => {
    throw new Error(`REDIRECT ${path}`)
  }),
}))
vi.mock("@/lib/data/account", () => ({
  readAccount: vi.fn(),
  readForAccount: vi.fn(),
}))
vi.mock("@/lib/data/pincode", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/data/pincode")>()),
  readPincode: vi.fn(),
}))
vi.mock("@/lib/medusa/sdk", () => ({ medusa: vi.fn() }))
vi.mock("@/lib/report", () => ({ reportFailure: vi.fn() }))

const session = { token: "jwt.customer", customerId: "cus_1" }
const headers = { authorization: "Bearer jwt.customer" }

const sdk = {
  store: { customer: { createAddress: vi.fn(), updateAddress: vi.fn(), deleteAddress: vi.fn() } },
}

const account = (addresses: Account["addresses"] = []): Account => ({
  email: "priya@example.com",
  first_name: "Priya",
  last_name: "Sen",
  name: "Priya Sen",
  phone: null,
  addresses,
})

const form = (fields: Record<string, string>) => {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) data.set(name, value)
  return data
}

const priya = {
  first_name: "Priya",
  last_name: "Sen",
  phone: "98300 12345",
  address_1: "Flat 4B, Rosewood Apartments",
  address_2: "12 Lake Road, Ballygunge",
  landmark: "Near Lake Kalibari",
  city: "Kolkata",
  province: "in-wb",
  postal_code: "700029",
}

const written = {
  first_name: "Priya",
  last_name: "Sen",
  phone: "+919830012345",
  address_1: "Flat 4B, Rosewood Apartments",
  address_2: "12 Lake Road, Ballygunge",
  city: "Kolkata",
  province: "in-wb",
  postal_code: "700029",
  country_code: "in",
  metadata: { v: 1, landmark: "Near Lake Kalibari" },
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(medusa).mockReturnValue(sdk as never)
  vi.mocked(readForAccount).mockImplementation(async (_here, read) => read(session))
  vi.mocked(readAccount).mockResolvedValue(account())
})

describe("saveAddress", () => {
  it("refuses an address off the shared schema with each field's sentence, writing nothing", async () => {
    const state = await saveAddress(null, form({ ...priya, phone: "12345", province: "" }))
    expect(state).toEqual({
      ok: false,
      code: "invalid_address",
      message: "Fix 2 things to continue",
      errors: { phone: "Enter a 10-digit mobile number.", province: "Choose a state." },
      fields: { ...priya, phone: "12345", province: "", make_default: "" },
    })
    expect(sdk.store.customer.createAddress).not.toHaveBeenCalled()
  })

  it("makes the account's first address its default, and goes back to the Addresses page", async () => {
    await expect(saveAddress(null, form(priya))).rejects.toThrow("REDIRECT /account/addresses")
    expect(readForAccount).toHaveBeenCalledWith("/account/addresses/new", expect.any(Function))
    expect(sdk.store.customer.createAddress).toHaveBeenCalledWith(
      { ...written, is_default_shipping: true },
      { fields: "id" },
      headers
    )
  })

  it("adds a second address beside the default unless the box asks for it", async () => {
    vi.mocked(readAccount).mockResolvedValue(
      account([{ id: "caddr_1", isDefault: true, fields: { ...priya, phone: "9830012345" } }])
    )
    await expect(saveAddress(null, form(priya))).rejects.toThrow("REDIRECT")
    expect(sdk.store.customer.createAddress).toHaveBeenLastCalledWith(
      written,
      { fields: "id" },
      headers
    )
    await expect(saveAddress(null, form({ ...priya, make_default: "on" }))).rejects.toThrow(
      "REDIRECT"
    )
    expect(sdk.store.customer.createAddress).toHaveBeenLastCalledWith(
      { ...written, is_default_shipping: true },
      { fields: "id" },
      headers
    )
  })

  it("sends an edit to its own address, from its own page", async () => {
    await expect(
      saveAddress(null, form({ ...priya, address_id: "caddr_2", make_default: "on" }))
    ).rejects.toThrow("REDIRECT /account/addresses")
    expect(readForAccount).toHaveBeenCalledWith("/account/addresses/caddr_2", expect.any(Function))
    expect(sdk.store.customer.updateAddress).toHaveBeenCalledWith(
      "caddr_2",
      { ...written, is_default_shipping: true },
      { fields: "id" },
      headers
    )
    expect(sdk.store.customer.createAddress).not.toHaveBeenCalled()
  })

  it("keeps every field and says so plainly when Medusa refuses the write", async () => {
    sdk.store.customer.createAddress.mockRejectedValue(new Error("down"))
    expect(await saveAddress(null, form(priya))).toEqual({
      ok: false,
      code: "save_failed",
      message: "We couldn't save the address just now. Try again in a moment.",
      fields: { ...priya, make_default: "" },
    })
  })

  it("leaves an ended session to Sign in rather than calling it a failed save", async () => {
    const ended = new FetchError("Unauthorized", "Unauthorized", 401)
    sdk.store.customer.createAddress.mockRejectedValue(ended)
    await expect(saveAddress(null, form(priya))).rejects.toBe(ended)
  })
})

describe("makeDefaultAddress", () => {
  it("makes the address the account's default through Medusa's own route", async () => {
    vi.mocked(readAccount).mockResolvedValue(
      account([{ id: "caddr_2", isDefault: false, fields: { ...priya, phone: "9830012345" } }])
    )
    await expect(makeDefaultAddress(form({ address_id: "caddr_2" }))).rejects.toThrow(
      "REDIRECT /account/addresses"
    )
    expect(sdk.store.customer.updateAddress).toHaveBeenCalledWith(
      "caddr_2",
      { ...written, is_default_shipping: true },
      { fields: "id" },
      headers
    )
  })
})

describe("makeDefaultAddress, the store's own cases", () => {
  it("opens the Edit of an address the rule refuses, writing nothing", async () => {
    // An address made in Admin, with no mobile number.
    vi.mocked(readAccount).mockResolvedValue(
      account([{ id: "caddr_2", isDefault: false, fields: { ...priya, phone: "" } }])
    )
    await expect(makeDefaultAddress(form({ address_id: "caddr_2" }))).rejects.toThrow(
      "REDIRECT /account/addresses/caddr_2"
    )
    expect(sdk.store.customer.updateAddress).not.toHaveBeenCalled()
  })

  it("changes nothing for an address the account doesn't keep", async () => {
    await expect(makeDefaultAddress(form({ address_id: "caddr_9" }))).rejects.toThrow(
      "REDIRECT /account/addresses"
    )
    expect(sdk.store.customer.updateAddress).not.toHaveBeenCalled()
  })
})

describe("deleteAddress", () => {
  it("deletes the address through Medusa's own route", async () => {
    await expect(deleteAddress(form({ address_id: "caddr_2" }))).rejects.toThrow(
      "REDIRECT /account/addresses"
    )
    expect(sdk.store.customer.deleteAddress).toHaveBeenCalledWith("caddr_2", headers)
    expect(sdk.store.customer.updateAddress).not.toHaveBeenCalled()
  })

  it("makes the next address the default when the default goes", async () => {
    const fields = { ...priya, phone: "9830012345" }
    vi.mocked(readAccount).mockResolvedValue(
      account([
        { id: "caddr_1", isDefault: true, fields },
        { id: "caddr_2", isDefault: false, fields },
      ])
    )
    await expect(deleteAddress(form({ address_id: "caddr_1" }))).rejects.toThrow("REDIRECT")
    expect(sdk.store.customer.updateAddress).toHaveBeenCalledWith(
      "caddr_2",
      { ...written, is_default_shipping: true },
      { fields: "id" },
      headers
    )
  })

  it("goes back to the Addresses page when the address is already gone", async () => {
    sdk.store.customer.deleteAddress.mockRejectedValue(
      new FetchError("Not found", "Not Found", 404)
    )
    await expect(deleteAddress(form({ address_id: "caddr_2" }))).rejects.toThrow(
      "REDIRECT /account/addresses"
    )
    expect(redirect).toHaveBeenCalledWith("/account/addresses")
  })
})

describe("the address actions, the store's own cases", () => {
  it("sends no id that isn't an address's into a backend path, deleting and saving nothing", async () => {
    for (const address_id of ["../carts/cart_1", "caddr_2/../../x", "caddr_2?x=1"]) {
      await expect(deleteAddress(form({ address_id }))).rejects.toThrow(
        "REDIRECT /account/addresses"
      )
      expect(await saveAddress(null, form({ ...priya, address_id }))).toMatchObject({
        ok: false,
        code: "save_failed",
      })
    }
    expect(sdk.store.customer.deleteAddress).not.toHaveBeenCalled()
    expect(sdk.store.customer.updateAddress).not.toHaveBeenCalled()
  })

  it("sends an id in Medusa's own shape on, as Medusa 2.23 names an account's address", async () => {
    const address_id = "cuaddr_01MA2ECNSAAS6N5FM6B394SV9A"
    await expect(deleteAddress(form({ address_id }))).rejects.toThrow("REDIRECT /account/addresses")
    expect(sdk.store.customer.deleteAddress).toHaveBeenCalledWith(address_id, headers)
  })
})

describe("lookupAddressPin", () => {
  it("refuses anything but six digits before any read", async () => {
    expect(await lookupAddressPin(null, form({ postal_code: "7000" }))).toMatchObject({
      ok: false,
      code: "invalid_pincode",
      pincode: "7000",
    })
    expect(readPincode).not.toHaveBeenCalled()
  })

  it("answers the PIN's state, district and whether we deliver there", async () => {
    vi.mocked(readPincode).mockResolvedValue({
      state_code: "in-wb",
      state_name: "West Bengal",
      district_suggestion: "Birbhum",
      serviceable: true,
      cod_available: true,
      cod_reason: null,
      promise: null,
    })
    expect(await lookupAddressPin(null, form({ postal_code: "731204" }))).toMatchObject({
      ok: true,
      pincode: "731204",
      state_code: "in-wb",
      district: "Birbhum",
      delivery: { note: "We deliver to 731204." },
    })
    expect(readPincode).toHaveBeenCalledWith("731204", { kind: "piece", variantId: null })
  })
})
