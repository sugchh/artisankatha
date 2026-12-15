import { z } from "zod"

import { COD_REFUSAL_REASONS } from "../cod"
import { DeliveryPromise } from "./days"
import { repeatable } from "./query"

// GET /store/pincodes/:pincode: the shopper's PIN code in the path, under the shared PIN rule, and
// in the query the way to pay and the pieces asked about. It answers one shape whichever way the
// courier answered. The backend types its answer with the DTO, and the storefront reads the body
// with the schema.

// Paying online or in cash: a courier that can't be asked leaves paying online open and cash on
// delivery closed. The pieces asked about are the variant chosen on a piece's page, or the bag at
// the checkout (`cart_id`). The promise counts the longest dispatch lead time among them, so a
// piece made to order gets its own window, and a bag's cash on delivery is judged by the whole
// cash rule over its pieces and its total.
export const PincodeQuery = z.object({
  mode: z.enum(["prepaid", "cod"]),
  // A piece's page asks about its chosen variant, so a few short ids are plenty.
  variant_id: repeatable(20, 100),
  cart_id: z.string().trim().min(1).optional(),
})

export type PincodeQueryInput = z.infer<typeof PincodeQuery>
export type PaymentMode = PincodeQueryInput["mode"]

// The state and district come from the courier's postcode directory, and are null when it doesn't
// know the PIN code or can't be asked. Served and cash on delivery are read apart, so a PIN code
// that couriers serve for prepaid parcels alone reads as served without cash. `cod_reason` names
// the rule that keeps cash on delivery off, so the checkout can say why, and is null while cash is
// open. The promise is null whenever the courier gave no estimate, so a page shows dates only when
// there are honest ones.
export const PincodeResponse = z.object({
  /** As an address keeps it: `in-wb`. */
  state_code: z.string().nullable(),
  state_name: z.string().nullable(),
  district_suggestion: z.string().nullable(),
  serviceable: z.boolean(),
  cod_available: z.boolean(),
  cod_reason: z.enum(COD_REFUSAL_REASONS).nullable(),
  promise: DeliveryPromise.nullable(),
})

export type PincodeDTO = z.infer<typeof PincodeResponse>
