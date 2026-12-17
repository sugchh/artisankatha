import type { Metadata } from "next"

import { SavedAddressesPage } from "@/components/account/saved-addresses"

// The account's saved addresses (ADR 0136), which the checkout offers first.
export const metadata: Metadata = {
  title: "Your addresses",
  robots: { index: false, follow: false },
}

export default function AccountAddressesRoute() {
  return <SavedAddressesPage />
}
