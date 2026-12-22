import { BUSINESS } from "@artisankatha/shared"
import { cacheLife } from "next/cache"
import Link from "next/link"

import { ChalkAside } from "@/components/editorial/chalk-aside"
import { Lockup } from "@/components/layout/lockup"
import { FOOTER_GROUPS, LEGAL_LINKS } from "@/components/layout/navigation"
import {
  OFF_CHECKOUT,
  UNDER_SEARCH_LOADER,
  UNDER_SEARCH_START,
  groupLabel,
  pageContainer,
} from "@/lib/layout"

// The footer (DESIGN.md, Footer): the brand column with the lockup, what the stall is and the chalk
// sign-off, beside two columns of links from 1,024 px and over them below it. With the text
// enlarged the link columns go under the brand column once they can't have 420 px beside it. Then
// the legal line under a jute rule, with the links India's E-Commerce Rules and Razorpay ask for.
// The checkout shows no footer.
const LINK =
  "inline-flex min-h-11 min-w-11 items-center text-body text-kajal no-underline hover:underline"
const LEGAL_LINK =
  "inline-flex min-h-11 min-w-11 items-center text-small text-dust no-underline hover:underline"

/** The footer of every page. */
export function SiteFooter() {
  return (
    <footer
      className={`bg-khadi pt-10 pb-9 md:pt-16 md:pb-10 ${OFF_CHECKOUT} ${UNDER_SEARCH_START} ${UNDER_SEARCH_LOADER}`}
    >
      <div className={pageContainer}>
        <div className="flex flex-col gap-8 lg:flex-row lg:flex-wrap lg:gap-x-16">
          <div className="flex max-w-105 flex-col items-start gap-5 lg:basis-105">
            <Lockup place="footer" />
            <p>{BUSINESS.blurb}</p>
            <ChalkAside state="footer" />
          </div>
          <div className="grid grow grid-cols-2 gap-x-4 gap-y-6 lg:basis-105 lg:gap-x-10">
            {FOOTER_GROUPS.map(({ heading, links }) => {
              const id = `footer-${heading.toLowerCase().replaceAll(" ", "-")}`
              return (
                <nav key={heading} aria-labelledby={id}>
                  <h2 id={id} className={groupLabel}>
                    {heading}
                  </h2>
                  <ul className="mt-2">
                    {links.map((link) => (
                      <li key={link.label}>
                        <Link href={link.href} className={LINK}>
                          {link.label}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </nav>
              )
            })}
          </div>
        </div>
        <div className="mt-10 flex flex-col gap-x-6 gap-y-1 border-t-1 border-jute pt-6 text-small text-dust lg:mt-12 lg:flex-row lg:flex-wrap lg:items-center">
          <LegalLine />
          <nav aria-label="Legal" className="lg:ml-auto">
            <ul className="flex flex-wrap gap-x-4">
              {LEGAL_LINKS.map((link) => (
                <li key={link.label}>
                  <Link href={link.href} className={LEGAL_LINK}>
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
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
    <p>
      © {new Date().getFullYear()} {BUSINESS.project_of}. GSTIN {BUSINESS.gstin} (
      {BUSINESS.legal_name}). Prices in rupees.
    </p>
  )
}
