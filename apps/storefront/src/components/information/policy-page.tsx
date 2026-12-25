import { formatFullDate } from "@artisankatha/shared"
import type { Metadata } from "next"

import { Markdown } from "@/components/editorial/markdown"
import { Lead } from "@/components/information/lead"
import { PolicyMenu } from "@/components/information/policy-menu"
import { LandOnPart } from "@/components/layout/land-on-part"
import { CRUMBS, POLICY_LINKS } from "@/components/layout/navigation"
import { PageBreadcrumb } from "@/components/layout/page-breadcrumb"
import { plainText } from "@/lib/business-settings"
import { readPolicyContent, type PolicyKind } from "@/lib/content"
import { informationMetadata } from "@/lib/information-metadata"
import { pageFrame } from "@/lib/layout"

// A policy (DESIGN.md, Help and the policies; ADR 0125): its trail through Help, the policy menu
// and the prose of its content file, each section under an h2 with an anchor of its own, so
// `/policies/delivery-and-returns#returns` is an address. From 1,024 px the menu stands at the
// left, 96 px from the prose, which goes under it once it can't have 24rem beside it, as with the
// text enlarged. The page reads the release's own file and the business record alone, so Next.js
// draws it once, at the build.

/** A policy's title and description for a search engine, from its file, at its own address. */
export async function policyMetadata(kind: PolicyKind): Promise<Metadata> {
  const { title, lead } = await readPolicyContent(kind)
  return informationMetadata(
    { title, lead: plainText(lead) },
    String(POLICY_LINKS[kind].href.pathname)
  )
}

export async function PolicyPage({ kind }: { kind: PolicyKind }) {
  const { title, lead, last_updated, body } = await readPolicyContent(kind)
  return (
    <div className={pageFrame}>
      {/* The h1 names the policy, so the trail ends at Help. */}
      <PageBreadcrumb trail={[CRUMBS.home, CRUMBS.help]} />
      <div className="mt-6 lg:mt-10 lg:flex lg:flex-wrap lg:items-start lg:gap-x-24 lg:gap-y-8">
        <PolicyMenu current={POLICY_LINKS[kind]} />
        <article className="mt-8 min-w-0 lg:mt-0 lg:max-w-measure lg:grow lg:basis-96">
          <h1 className="text-h1 text-kajal">{title}</h1>
          <Lead text={plainText(lead)} />
          <p className="mt-3 text-small text-dust">Last updated {formatFullDate(last_updated)}</p>
          <div className="mt-10">
            <Markdown body={body} />
          </div>
          <LandOnPart />
        </article>
      </div>
    </div>
  )
}
