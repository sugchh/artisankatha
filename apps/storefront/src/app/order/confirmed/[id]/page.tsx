import type { Metadata } from "next"

import { ConfirmationPage } from "@/components/order/confirmation-page"

// An order's page (ADR 0101): its static shell answers at once, and the order streams in. An order
// belongs to one shopper, so a search engine is asked to leave the page out. The tab's title needs
// no read, so it waits for nothing: the id in the address names the page and grants nothing.
export const metadata: Metadata = {
  title: "Order placed",
  robots: { index: false, follow: false },
}

export default function OrderRoute({ params }: Readonly<{ params: Promise<{ id: string }> }>) {
  return <ConfirmationPage params={params} />
}
