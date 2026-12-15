import type { Metadata } from "next"

import { CraftCards } from "@/components/editorial/craft-card"
import { CRUMBS } from "@/components/layout/navigation"
import { PageBreadcrumb } from "@/components/layout/page-breadcrumb"
import { PageHead } from "@/components/layout/page-head"
import { ScopeEmpty } from "@/components/listing/scope-empty"
import { readLiveCraftRows } from "@/lib/crafts"
import { readCatalog } from "@/lib/data/pieces"
import { pageContainer } from "@/lib/layout"

// The page takes nothing from its address, so it is one page for a search engine. It has no
// photograph of its own, so its social card is the brand card (ADR 0104).
export const metadata: Metadata = {
  title: CRUMBS.crafts.name,
  description:
    "The crafts with pieces in the stall, each with its place, its pieces and a page of its own.",
  alternates: { canonical: CRUMBS.crafts.path },
  robots: { index: true, follow: true },
}

// Nothing of this page shows before its read answers, so it may block (ADR 0048).
export const instant = false

/**
 * Crafts of India: every craft with pieces for sale, most sold first, each leading to its own page.
 * One cached read of the stall answers the counts and the photographs; the places and the sentences
 * ship with the release.
 */
export default async function CraftsPage() {
  const rows = await readLiveCraftRows(await readCatalog())
  return (
    <div className={`${pageContainer} pt-4 pb-12 lg:pt-6`}>
      <PageBreadcrumb trail={[CRUMBS.home]} page={CRUMBS.crafts} />
      <PageHead
        name={CRUMBS.crafts.name}
        intro="Each craft has its own page, with its story and every piece we have of it."
      />
      {rows.length > 0 ? (
        <CraftCards rows={rows} />
      ) : (
        // No craft for sale is no piece for sale, so the page says what the empty shop says.
        <div className="mt-8">
          <ScopeEmpty wayOn={{ label: "Back to home", path: CRUMBS.home.path }} />
        </div>
      )}
    </div>
  )
}
