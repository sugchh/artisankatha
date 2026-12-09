import type { AddressBody } from "@artisankatha/shared"

/**
 * An address as the checkout writes it, the only shape the backend takes (ADR 0099). `change` sets
 * the fields a suite needs, such as its own PIN code or number.
 */
export function checkoutAddress(change: Partial<AddressBody> = {}): AddressBody {
  return {
    first_name: "Asha",
    last_name: "Sen",
    phone: "+919876543210",
    address_1: "12 Lake Road",
    address_2: "Southern Avenue",
    city: "Kolkata",
    province: "in-wb",
    postal_code: "700029",
    country_code: "in",
    metadata: { v: 1, landmark: null },
    ...change,
  }
}
