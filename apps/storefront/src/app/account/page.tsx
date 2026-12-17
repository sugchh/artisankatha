import type { Metadata } from "next"

import { AccountOrdersPage } from "@/components/account/account-orders-page"

// Your orders, the account's first page (ADR 0136). An account belongs to one shopper, so a search
// engine is asked to leave its pages out.
export const metadata: Metadata = { title: "Your orders", robots: { index: false, follow: false } }

export default function AccountRoute({
  searchParams,
}: Readonly<{ searchParams: Promise<Record<string, string | string[] | undefined>> }>) {
  return <AccountOrdersPage searchParams={searchParams} />
}
