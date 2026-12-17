import type { Metadata } from "next"

import { AccountDetailsPage } from "@/components/account/account-details-page"

// Your details (ADR 0136): the name and phone, the email, the ways the account signs in.
export const metadata: Metadata = { title: "Your details", robots: { index: false, follow: false } }

export default function AccountDetailsRoute({
  searchParams,
}: Readonly<{ searchParams: Promise<Record<string, string | string[] | undefined>> }>) {
  return <AccountDetailsPage searchParams={searchParams} />
}
