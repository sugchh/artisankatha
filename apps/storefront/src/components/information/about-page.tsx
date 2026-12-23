import { paragraphsOf } from "@artisankatha/shared"
import { ArrowRightIcon } from "lucide-react"
import Link from "next/link"

import { ChalkGreeting } from "@/components/editorial/chalk-aside"
import { PhotoTrio, besideTrio, trioCell, trioTracks } from "@/components/editorial/photo-trio"
import { StallStatements } from "@/components/editorial/stall-statements"
import { Lead } from "@/components/information/lead"
import { CRUMBS, NEW_IN } from "@/components/layout/navigation"
import { PageBreadcrumb } from "@/components/layout/page-breadcrumb"
import { buttonVariants } from "@/components/ui/button-variants"
import { readAbout } from "@/lib/data/about"
import {
  headedSection,
  pageContainer,
  phoneInset6,
  sectionHeadingCell,
  sectionWordsCell,
} from "@/lib/layout"
import { cn } from "@/lib/utils"

// About (ADR 0175): the greeting in chalk, the h1 and the lead beside three photographs; who runs
// the stall; how it works, in three statements; and the way to the newest pieces on a khadi band,
// the page's one haldi button. Every word and photograph is the operator's saved version, or the
// release's words with no photographs, and the page reads nothing else. So Next.js keeps it as HTML
// and draws it again only after a save. The words are plain text, drawn as they were typed.
const SECTION_GAP = "mt-12 lg:mt-16 xl:mt-24"
/** How many of the saved photographs the opening shows. */
const OPENING = 3

export async function AboutPage() {
  const { words, photographs } = await readAbout()
  return (
    <div className="pb-12 lg:pb-16 xl:pb-24">
      <div className={cn(pageContainer, "pt-4 lg:pt-6")}>
        <PageBreadcrumb trail={[CRUMBS.home]} page={CRUMBS.about} />
        <div className={cn("mt-6 grid gap-y-8 lg:mt-10", trioTracks)}>
          <div className={cn("row-start-2", besideTrio)}>
            <ChalkGreeting words={words.greeting} />
            <h1 className="mt-2 text-h1 text-balance text-kajal">{words.title}</h1>
            <Lead text={words.lead} />
          </div>
          <PhotoTrio
            photos={photographs.slice(0, OPENING)}
            className={cn("row-start-1", trioCell)}
          />
        </div>
      </div>
      <section aria-labelledby="owner-heading" className={cn(pageContainer, SECTION_GAP)}>
        <div className={headedSection}>
          <h2 id="owner-heading" className={`text-h2 text-kajal ${sectionHeadingCell}`}>
            {words.owner_heading}
          </h2>
          <div className={`mt-4 ${sectionWordsCell}`}>
            {paragraphsOf(words.owner_text).map((paragraph, at) => (
              <p key={at} className="mt-4 max-w-measure text-body text-kajal first:mt-0">
                {paragraph}
              </p>
            ))}
          </div>
        </div>
      </section>
      <StallStatements
        heading={words.works_heading}
        statements={[
          { title: words.first_statement_title, statement: words.first_statement_text },
          { title: words.second_statement_title, statement: words.second_statement_text },
          { title: words.third_statement_title, statement: words.third_statement_text },
        ]}
        className={SECTION_GAP}
      />
      <section aria-labelledby="close-heading" className={cn(pageContainer, SECTION_GAP)}>
        <div
          className={`flex flex-col gap-6 rounded-lg border border-transparent bg-khadi bg-clip-padding px-6 py-8 md:flex-row md:items-center md:justify-between md:px-10 ${phoneInset6}`}
        >
          <div>
            <h2 id="close-heading" className="text-h2 text-kajal">
              {words.close_heading}
            </h2>
            <p className="mt-2 text-body text-kajal">{words.close_line}</p>
          </div>
          <Link
            href={NEW_IN.href}
            className={cn(buttonVariants({ size: "lg" }), "shrink max-md:w-full")}
          >
            {words.last_button}
            <ArrowRightIcon aria-hidden="true" focusable="false" />
          </Link>
        </div>
      </section>
    </div>
  )
}
