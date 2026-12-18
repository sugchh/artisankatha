import { MedusaError } from "@medusajs/framework/utils"

import { ShiprocketError, type PickupLocation } from "../client"
import { checkPickupLocation, pickupDifferences } from "../pickup"

// The store's own cases for the pickup check that setup-store --check runs (ADR 0141). The seam is
// the read of the account's locations: a stand-in answers, and nothing reaches Shiprocket.
// integration-tests/http/setup-store.spec.ts runs it against the fake Shiprocket.

const NAME = "Para, Purulia"
const location: PickupLocation = {
  name: NAME,
  address: "12 Lake Road",
  address_2: "",
  city: "Purulia",
  state: "West Bengal",
  pin_code: "723155",
}
const warehouse = { address_1: "12 Lake Road", province: "in-wb", postal_code: "723155" }

describe("pickupDifferences", () => {
  it("finds none when the PIN, the state and the address line agree", () => {
    expect(pickupDifferences(location, warehouse)).toEqual([])
  })

  it("reads the address line whatever its case, its spaces or a full stop at its end", () => {
    const written = { ...location, address: "  12  LAKE road. " }
    expect(pickupDifferences(written, warehouse)).toEqual([])
  })

  it("compares the state by its code, so Shiprocket's name and an old name meet the address's code", () => {
    expect(pickupDifferences({ ...location, state: "WEST BENGAL" }, warehouse)).toEqual([])
    const odisha = { ...warehouse, province: "in-od" }
    expect(pickupDifferences({ ...location, state: "Orissa" }, odisha)).toEqual([])
  })

  it("names each field that differs, as Shiprocket and the warehouse have it", () => {
    const moved = { address_1: "4 Gariahat Road", province: "in-as", postal_code: "700029" }
    expect(pickupDifferences(location, moved)).toEqual([
      { field: "PIN", shiprocket: "723155", ours: "700029" },
      { field: "state", shiprocket: "West Bengal", ours: "Assam" },
      { field: "address line", shiprocket: '"12 Lake Road"', ours: '"4 Gariahat Road"' },
    ])
  })

  it("names a field the warehouse lacks, or a state it can't read, as such", () => {
    expect(pickupDifferences(location, { address_1: "12 Lake Road" })).toEqual([
      { field: "PIN", shiprocket: "723155", ours: "none" },
      { field: "state", shiprocket: "West Bengal", ours: "none" },
    ])
    expect(pickupDifferences(location, { ...warehouse, province: "Bengal" })).toEqual([
      { field: "state", shiprocket: "West Bengal", ours: "Bengal" },
    ])
  })
})

describe("checkPickupLocation", () => {
  const reads = (locations: PickupLocation[]) => async () => locations

  it("compares the location under the name, among the account's others", async () => {
    const other = { ...location, name: "Kolkata returns desk", pin_code: "700029" }
    expect(await checkPickupLocation(reads([other, location]), NAME, warehouse)).toEqual({
      found: "location",
      differences: [],
    })
  })

  it("says when the account has no location under the name", async () => {
    const other = { ...location, name: "para, purulia" }
    expect(await checkPickupLocation(reads([other]), NAME, warehouse)).toEqual({ found: "none" })
  })

  it("says why the locations couldn't be read, when Shiprocket is down or the API user isn't set", async () => {
    const down = async () => {
      throw new ShiprocketError("unavailable", "the courier API is unavailable (pickup_locations)")
    }
    expect(await checkPickupLocation(down, NAME, warehouse)).toEqual({
      found: "unread",
      reason: "the courier API is unavailable (pickup_locations)",
    })
    const unset = async () => {
      throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "Shiprocket isn't set up")
    }
    expect(await checkPickupLocation(unset, NAME, warehouse)).toEqual({
      found: "unread",
      reason: "Shiprocket isn't set up",
    })
  })

  it("lets any other error through", async () => {
    const broken = async () => {
      throw new TypeError("a bug")
    }
    await expect(checkPickupLocation(broken, NAME, warehouse)).rejects.toThrow(TypeError)
  })
})
