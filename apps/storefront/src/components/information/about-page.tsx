import { pieces } from "@artisankatha/shared"
import { ArrowRightIcon } from "lucide-react"
import Link from "next/link"
import { connection } from "next/server"
import type { ReactNode } from "react"

import { ChalkAside } from "@/components/editorial/chalk-aside"
import { CraftTiles } from "@/components/editorial/craft-tiles"
import { Markdown } from "@/components/editorial/markdown"
import { PhotoTrio, besideTrio, trioCell, trioTracks } from "@/components/editorial/photo-trio"
import { StallStatements } from "@/components/editorial/stall-statements"
import { Lead } from "@/components/information/lead"
import { CRUMBS, NEW_IN } from "@/components/layout/navigation"
import { PageBreadcrumb } from "@/components/layout/page-breadcrumb"
import { buttonVariants } from "@/components/ui/button-variants"
import { aboutPhotographs } from "@/lib/about"
import { readAboutContent } from "@/lib/content"
import { readLiveCraftRows } from "@/lib/crafts"
import { catalogPage } from "@/lib/data/pieces"
import {
  headedSection,
  pageContainer,
  phoneInset6,
  sectionHeadingCell,
  sectionWordsCell,
} from "@/lib/layout"
import { cn } from "@/lib/utils"

// About (ADR 0125): the chalk aside, the h1 and the lead beside three photographs of what the stall
// sells; "Who runs the stall", in the owner's words; "What we sell", the crafts with pieces for
// sale as the home's tiles; "How the stall works", each statement in full; and the way to the
// newest pieces on a khadi band, the page's one haldi button. The words are content/about.md's, and one cached read
// of the stall answers everything else.
const SECTION_GAP = "mt-12 lg:mt-16 xl:mt-24"

/** A section headed at its left from 1,024 px, its words beside the heading. */
function AboutSection({
  id,
  heading,
  children,
  under,
}: {
  id: string
  heading: string
  children: ReactNode
  /** What stands under both, across the page's column. */
  under?: ReactNode
}) {
  return (
    <section aria-labelledby={id} className={cn(pageContainer, SECTION_GAP)}>
      <div className={headedSection}>
        <h2 id={id} className={`text-h2 text-kajal ${sectionHeadingCell}`}>
          {heading}
        </h2>
        <div className={`mt-4 ${sectionWordsCell}`}>{children}</div>
      </div>
      {under}
    </section>
  )
}

export async function AboutPage() {
  // The stall is read at a request, so the build never asks Medusa.
  await connection()
  const [about, catalogue] = await Promise.all([readAboutContent(), catalogPage({})])
  const crafts = await readLiveCraftRows(catalogue)
  const photographs = aboutPhotographs(
    catalogue,
    crafts.map(({ images }) => images[0] ?? null)
  )
  return (
    <div className="pb-12 lg:pb-16 xl:pb-24">
      <div className={cn(pageContainer, "pt-4 lg:pt-6")}>
        <PageBreadcrumb trail={[CRUMBS.home]} page={CRUMBS.about} />
        <div className={cn("mt-6 grid gap-y-8 lg:mt-10", trioTracks)}>
          <div className={cn("row-start-2", besideTrio)}>
            <ChalkAside state="about" />
            <h1 className="mt-2 text-h1 text-balance text-kajal">{about.title}</h1>
            <Lead text={about.lead} />
          </div>
          <PhotoTrio photos={photographs} className={cn("row-start-1", trioCell)} />
        </div>
      </div>
      {about.owner ? (
        <AboutSection id="owner-heading" heading="Who runs the stall">
          <Markdown body={about.owner} />
        </AboutSection>
      ) : null}
      {crafts.length > 0 ? (
        <AboutSection
          id="sells-heading"
          heading="What we sell"
          under={<CraftTiles rows={crafts} className="mt-8 lg:mt-10" />}
        >
          <p className="max-w-measure">{about.crafts_line}</p>
        </AboutSection>
      ) : null}
      <StallStatements statements={about.statements} inFull className={SECTION_GAP} />
      <section aria-labelledby="close-heading" className={cn(pageContainer, SECTION_GAP)}>
        <div
          className={`flex flex-col gap-6 rounded-lg border border-transparent bg-khadi bg-clip-padding px-6 py-8 md:flex-row md:items-center md:justify-between md:px-10 ${phoneInset6}`}
        >
          <div>
            <h2 id="close-heading" className="text-h2 text-kajal">
              Come and look around
            </h2>
            {catalogue.total > 0 ? (
              <p className="mt-2 text-body text-kajal">
                {`${pieces(catalogue.total)} from ${crafts.length} ${crafts.length === 1 ? "craft" : "crafts"}, newest first.`}
              </p>
            ) : null}
          </div>
          <Link
            href={NEW_IN.href}
            className={cn(buttonVariants({ size: "lg" }), "shrink max-md:w-full")}
          >
            See what&apos;s new
            <ArrowRightIcon aria-hidden="true" focusable="false" />
          </Link>
        </div>
      </section>
    </div>
  )
}
