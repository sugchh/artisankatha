import type { SearchParams } from "@artisankatha/shared"
import type { Metadata } from "next"

import { OrderViewPage } from "@/components/order/order-link-page"

// The order link's page (ADR 0145): read from the order cookie at each request, behind the loader
// (ADR 0159). An order belongs to one shopper, so a search engine is asked to leave the page out,
// as robots.txt keeps `/order` from being crawled. The tab's title needs no read: the page names no
// order until the cookie does.
export const metadata: Metadata = {
  title: "Your order",
  robots: { index: false, follow: false },
}

export default function OrderViewRoute({
  searchParams,
}: Readonly<{ searchParams: Promise<SearchParams> }>) {
  return <OrderViewPage searchParams={searchParams} />
}
