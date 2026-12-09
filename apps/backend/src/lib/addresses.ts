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
