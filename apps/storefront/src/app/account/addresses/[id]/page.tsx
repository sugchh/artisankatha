import type { Metadata } from "next"

import { AddressFormPage } from "@/components/account/address-form-page"

// Edit one of the account's addresses (ADR 0136). Another account's address is not found.
export const metadata: Metadata = {
  title: "Edit the address",
  robots: { index: false, follow: false },
}

export default function EditAddressRoute({
  params,
}: Readonly<{ params: Promise<{ id: string }> }>) {
  return <AddressFormPage params={params} />
}
