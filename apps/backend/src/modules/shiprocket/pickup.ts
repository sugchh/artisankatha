import { findIndianState } from "@artisankatha/shared"
import { MedusaError } from "@medusajs/framework/utils"

import { ShiprocketError, type PickupLocation } from "./client"

// The pickup location every parcel names (ADR 0141): the owner makes it in Shiprocket's panel with
// the warehouse's address, under the business record's name. setup-store --check reads the
// account's locations and compares that one with the warehouse; nothing here writes to Shiprocket.

/** The parts of the warehouse's address a courier picks a parcel up by. */
export type PickupAddress = Readonly<{
  address_1?: string | null
  province?: string | null
  postal_code?: string | null
}>

/** A field where Shiprocket's location and the warehouse differ, each as a person would read it. */
export type PickupDifference = Readonly<{
  field: "PIN" | "state" | "address line"
  shiprocket: string
  ours: string
}>

/** What the account holds under the name: couldn't be read, no such location, or how it differs. */
export type PickupCheck =
  | Readonly<{ found: "unread"; reason: string }>
  | Readonly<{ found: "none" }>
  | Readonly<{ found: "location"; differences: readonly PickupDifference[] }>

/**
 * Reads the account's pickup locations and compares the one under `name` with the address. A
 * Shiprocket that is down or refuses the API user, or a backend without the API user, is `unread`,
 * with the reason; any other error is a fault, thrown.
 */
export async function checkPickupLocation(
  read: () => Promise<readonly PickupLocation[]>,
  name: string,
  address: PickupAddress
): Promise<PickupCheck> {
  let locations: readonly PickupLocation[]
  try {
    locations = await read()
  } catch (error) {
    if (error instanceof ShiprocketError || MedusaError.isMedusaError(error)) {
      return { found: "unread", reason: (error as Error).message }
    }
    throw error
  }
  const location = locations.find((candidate) => candidate.name === name)
  if (!location) return { found: "none" }
  return { found: "location", differences: pickupDifferences(location, address) }
}

/**
 * The three things a courier picks a parcel up by: the PIN, the state and the address line, compared
 * as a person reads them, whatever the case, the spaces or a full stop at the end. The state is
 * compared by its code, so Shiprocket's name for it and the address's code meet in the shared table.
 */
export function pickupDifferences(
  location: PickupLocation,
  address: PickupAddress
): PickupDifference[] {
  const shown = (value: string | null | undefined) => value?.trim() || "none"
  const differences: PickupDifference[] = []
  const pin = address.postal_code?.trim() ?? ""
  if (location.pin_code.trim() !== pin) {
    differences.push({ field: "PIN", shiprocket: shown(location.pin_code), ours: shown(pin) })
  }
  const state = findIndianState(address.province ?? "")
  if (!state || findIndianState(location.state)?.code !== state.code) {
    differences.push({
      field: "state",
      shiprocket: shown(location.state),
      ours: shown(state?.name ?? address.province),
    })
  }
  const line = (value: string | null | undefined) =>
    (value ?? "").trim().replace(/\s+/g, " ").replace(/\.$/, "").toLowerCase()
  if (line(location.address) !== line(address.address_1)) {
    differences.push({
      field: "address line",
      shiprocket: `"${location.address.trim()}"`,
      ours: `"${address.address_1?.trim() ?? ""}"`,
    })
  }
  return differences
}
