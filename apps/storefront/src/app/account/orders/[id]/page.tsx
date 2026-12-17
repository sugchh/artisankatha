import type { Metadata } from "next"

import { AccountOrderPage } from "@/components/account/account-order-page"

// One of the account's orders, in the account's frame (ADR 0136). The tab's title needs no read.
export const metadata: Metadata = { title: "Your order", robots: { index: false, follow: false } }

export default function AccountOrderRoute({
  params,
}: Readonly<{ params: Promise<{ id: string }> }>) {
  return <AccountOrderPage params={params} />
}
