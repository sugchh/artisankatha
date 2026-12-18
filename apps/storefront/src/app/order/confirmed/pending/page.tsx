import type { SearchParams } from "@artisankatha/shared"
import type { Metadata } from "next"
import { connection } from "next/server"

import { PendingPage, attemptIdOf } from "@/components/order/pending-page"
import { CONFIRMING_TITLE, attemptOutcome, titleOf } from "@/lib/confirming"
import { readAttempt } from "@/lib/data/attempt"

type Props = Readonly<{ searchParams: Promise<SearchParams> }>

/**
 * The payment-confirming page's tab (ADR 0138), titled as its h1 says where the payment stands. It
 * reads the attempt after connection(), the read the page's section shares. A read that fails is
 * titled as confirming, unreported: the section meets the same failure, which takes it to the
 * error page and its report. An attempt belongs to one shopper, so a search engine is asked to
 * leave the page out whatever it says.
 */
export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  await connection()
  const attemptId = attemptIdOf(await searchParams)
  const read = attemptId ? readAttempt(attemptId) : Promise.resolve(null)
  const title = await read
    .then((attempt) => titleOf(attemptOutcome(attempt)))
    .catch(() => CONFIRMING_TITLE)
  return { title, robots: { index: false, follow: false } }
}

export default function PendingRoute({ searchParams }: Props) {
  return <PendingPage searchParams={searchParams} />
}
