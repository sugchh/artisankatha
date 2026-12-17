import type { Metadata } from "next"

import { AddressFormPage } from "@/components/account/address-form-page"

// Add an address to the account (ADR 0136).
export const metadata: Metadata = {
  title: "Add an address",
  robots: { index: false, follow: false },
}

export default function NewAddressRoute() {
  return <AddressFormPage />
}
