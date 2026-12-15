"use server"

import { isIndianPin } from "@artisankatha/shared"

import { field } from "@/lib/account"
import type { GuardCode } from "@/lib/action-state"
import { readProduct } from "@/lib/data/pieces"
import {
  invalidPin,
  pinLookupFailure,
  readPincode,
  type PinLookupFailure,
} from "@/lib/data/pincode"
import { deliveryMessage, type DeliveryTone } from "@/lib/delivery-check"

/**
 * What the delivery check answers a piece's page: the words for the PIN code with their tone, or
 * why there are none. A PIN code off the rule is the field's own refusal.
 */
export type DeliveryCheckState =
  | Readonly<{ ok: true; pincode: string; tone: DeliveryTone; message: string }>
  | (PinLookupFailure & Readonly<{ field?: "pincode" }>)
  | Readonly<{ ok: false; code: GuardCode; message: string; pincode: string }>
  | null

/**
 * The delivery check: the form on a piece's page posts the PIN code, and the page's handle and
 * variant. The piece comes from the cache, to learn whether it takes cash on delivery and to send
 * the variant, so a piece made to order gets its own window. A handle that can't be a piece's is no
 * piece, which readProduct answers without a read, and a variant the piece doesn't have is passed
 * over, not trusted. A read that fails, the piece's or the route's, answers with the PIN code kept,
 * so the shopper can try again where they are.
 */
export async function checkDelivery(
  _previous: DeliveryCheckState,
  formData: FormData
): Promise<DeliveryCheckState> {
  const pincode = field(formData, "pincode")
  if (!isIndianPin(pincode)) return { ...invalidPin(pincode), field: "pincode" }
  try {
    const piece = await readProduct(field(formData, "handle"))
    const variantId = field(formData, "variant")
    const variant = piece?.variants.find((candidate) => candidate.id === variantId)
    const answer = await readPincode(pincode, { kind: "piece", variantId: variant?.id ?? null })
    // A piece the store no longer shows says nothing against cash.
    const { tone, text } = deliveryMessage(pincode, answer, piece?.facts.cod_eligible ?? true)
    return { ok: true, pincode, tone, message: text }
  } catch (error) {
    return pinLookupFailure(error, pincode, "delivery_check_failed")
  }
}
