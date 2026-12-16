import type { Metadata } from "next"

import { CraftTilesSection } from "@/components/editorial/craft-tiles"
import { JustInSection } from "@/components/editorial/just-in"
import { Plate } from "@/components/editorial/plate"
import { StallStatements } from "@/components/editorial/stall-statements"
import { TypeRail } from "@/components/listing/type-rail"
import { readHome } from "@/lib/data/home"
import { env } from "@/lib/env"
import { JsonLd, organizationJsonLd, websiteJsonLd } from "@/lib/seo/json-ld"

// The home's words for a search result are the owner's, from the old store. Its social card is
// the brand card, so it sets no openGraph (ADR 0104).
export const metadata: Metadata = {
  description:
    "Handmade craft pieces from India, each listed with its craft, its place and what you'll receive.",
  alternates: { canonical: "/" },
}

// Nothing of this page shows before its reads answer, so it may block (ADR 0048).
export const instant = false

// The home: Shop by type, the plate, "Just in at the stall", the craft tiles, then "How the stall
// works". Each photograph shows once: the plate chooses first and Shop by type last (DESIGN.md,
// "The home's sections"). One read answers them all before the page is sent, with no Suspense
// boundary round them. So React puts a preload for the plate's lead photograph, the home's largest
// paint, into the page's <head>, and it starts to load before the scripts do (ADR 0047). With no
// batch, Just in's first row is the first screen's, and its first photograph the largest paint. The
// space under the last section is the home's section step: 48 px on a phone, 64 px from 1,024 px
// and 96 px from 1,440 px.
export default async function Home() {
  const origin = env().public.siteUrl
  const { types, plate, justIn, crafts, craftPhotos, statements } = await readHome()
  return (
    <div className="pb-12 lg:pb-16 xl:pb-24">
      <JsonLd data={organizationJsonLd(origin)} />
      <JsonLd data={websiteJsonLd(origin)} />
      <TypeRail types={types} marked={null} />
      <Plate plate={plate} />
      <JustInSection pieces={justIn} first={plate.kind === "store"} />
      <CraftTilesSection rows={crafts} photos={craftPhotos} />
      <StallStatements statements={statements} className="mt-12 lg:mt-16 xl:mt-24" />
    </div>
  )
}
