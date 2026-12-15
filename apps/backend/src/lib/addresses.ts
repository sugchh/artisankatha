import type {
  MedusaNextFunction,
  MedusaResponse,
  MedusaStoreRequest,
} from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { AccountAddressBody, AddressBody } from "@artisankatha/shared"

/** A store request whose body names an address, or is one. */
type AddressRequest = MedusaStoreRequest<Record<string, unknown>>

/** One of the shared address rules, as this file reads its answer. */
type Rule = { safeParse: (value: unknown) => { error?: { issues: { message: string }[] } } }

/** Throws the sentence of the address's first wrong field, the one the checkout shows under it. */
function check(rule: Rule, address: unknown): void {
  const { error } = rule.safeParse(address)
  if (error) throw new MedusaError(MedusaError.Types.INVALID_DATA, error.issues[0]!.message)
}

/**
 * Refuses a cart's address that the checkout would never write (ADR 0099). Medusa takes any text
 * as a PIN code, a state or a name, and an address with an id overwrites the address that has that
 * id, on any cart. So each address the request names must come as the checkout writes it.
 */
export function refuseOddCartAddresses(
  req: AddressRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) {
  for (const address of [req.body.shipping_address, req.body.billing_address]) {
    if (address !== undefined) check(AddressBody, address)
  }
  next()
}

/** Refuses an address for the account that the checkout would never write (ADR 0099). */
export function refuseOddAccountAddresses(
  req: AddressRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) {
  check(AccountAddressBody, req.body)
  next()
}

/**
 * A cart's delivery address as the checkout writes it, or null when it isn't one. Medusa writes a
 * new cart's address with its region's country alone, and copies the address to the order as it
 * is, so a request that skips the checkout could order a parcel with no name, street or number
 * (ADR 0099).
 */
export function deliveryAddressOf(
  address: Readonly<Record<string, unknown>> | null | undefined
): AddressBody | null {
  // The fields the checkout writes, out of all that Medusa keeps on an address.
  const written = Object.keys(AddressBody.shape).map((key) => [key, address?.[key]])
  return AddressBody.safeParse(Object.fromEntries(written)).data ?? null
}

/**
 * A bag's delivery address, or the refusal of a bag that has none the checkout writes: an order
 * needs the address the courier delivers to, and a cash order its PIN code too (ADR 0099).
 */
export function requireDeliveryAddress(address: AddressBody | null): AddressBody {
  if (!address) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "This bag needs a complete delivery address."
    )
  }
  return address
}
