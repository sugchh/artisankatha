import { cacheLife } from "next/cache"

import { Lockup } from "@/components/layout/lockup"
import { UNDER_SEARCH_START, pageContainer } from "@/lib/layout"

const BLURB =
  "ArtisanKatha is a project of Nanritam. It helps artisans from different regions of India earn a decent livelihood by selling their crafts."

/** The footer of every page: the lockup, whose project the stall is, then the legal line. */
export function SiteFooter() {
  return (
    <footer className={`bg-khadi pt-10 pb-9 md:pt-16 md:pb-10 ${UNDER_SEARCH_START}`}>
      <div className={pageContainer}>
        <div className="flex max-w-105 flex-col items-start gap-5">
          <Lockup place="footer" />
          <p>{BLURB}</p>
        </div>
        <LegalLine />
      </div>
    </footer>
  )
}

/**
 * The legal line, with the year read in a part that Next.js keeps for a day. A page drawn ahead of
 * time holds it, and no page waits for a request to show the year.
 */
async function LegalLine() {
  "use cache"
  cacheLife("days")
  return (
    <p className="mt-10 border-t-1 border-jute pt-6 text-small text-dust lg:mt-12">
      © {new Date().getFullYear()} Nanritam. GSTIN 19ACZFS8610F1ZG (SPECTRA). Prices in rupees.
    </p>
  )
}
