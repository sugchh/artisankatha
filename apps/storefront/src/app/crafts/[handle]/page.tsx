import { hasFilters, parseListingParams, type SearchParams } from "@artisankatha/shared"
import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { CraftOpening, CraftPhotograph } from "@/components/editorial/craft-opening"
import { CraftStory } from "@/components/editorial/craft-story"
import { craftCrumb, CRUMBS } from "@/components/layout/navigation"
import { PageBreadcrumb } from "@/components/layout/page-breadcrumb"
import { CraftPieces } from "@/components/listing/craft-pieces"
import { craftFigures, readCraftPage, readLiveCraftRows } from "@/lib/crafts"
import { readCatalog } from "@/lib/data/pieces"
import { pageContainer } from "@/lib/layout"
import { hasPage, scopeQuery } from "@/lib/listing"
import { craftPhoto, listingMetadata } from "@/lib/seo/canonical"

type Props = Readonly<{
  params: Promise<{ handle: string }>
  searchParams: Promise<SearchParams>
}>

/**
 * The craft's name, its summary, its canonical and its photograph, or "Page not found" for a handle
 * no craft has.
 */
export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const [{ handle }, search] = await Promise.all([params, searchParams])
  const page = await readCraftPage(handle)
  if (!page) return { title: "Page not found" }
  const { craft, content } = page
  return listingMetadata({
    name: craft.name,
    description: content.summary,
    path: craftCrumb(craft).path,
    params: search,
    image: craftPhoto(content.hero, craft.handle, await readCatalog()),
  })
}

// Nothing of this page shows before its reads answer, so it may block (ADR 0048).
export const instant = false

/**
 * A craft's own page: its trail, its names and figures, its story with its sources, then its pieces
 * for sale as a listing scoped to the craft, in the sort order its address asks for, 24 to a page.
 */
export default async function CraftPage({ params, searchParams }: Props) {
  const [{ handle }, search] = await Promise.all([params, searchParams])
  const page = await readCraftPage(handle)
  // A handle no craft has is an address nobody was given.
  if (!page) notFound()
  const { craft, content } = page
  // The craft is what the page lists, so a craft its address names filters nothing.
  const state = { ...parseListingParams(search), craft: [] }
  const scope = { kind: "craft", handle: craft.handle } as const
  const [catalogue, stall] = await Promise.all([
    readCatalog({ ...state, ...scopeQuery(scope) }),
    // The whole stall, for the other crafts, which the end panel names.
    readCatalog(),
  ])
  if (!hasPage(catalogue)) notFound()
  // Every piece of the craft, whatever the address filters: the figures and the end panel count
  // them, and an empty result shows the newest.
  const whole = hasFilters(state) ? await readCatalog(scopeQuery(scope)) : catalogue
  const others = (await readLiveCraftRows(stall)).filter((row) => row.craft.handle !== craft.handle)
  return (
    <div className={`${pageContainer} pt-4 pb-12 lg:pt-6`}>
      <PageBreadcrumb trail={[CRUMBS.home, CRUMBS.crafts]} page={craftCrumb(craft)} />
      <CraftOpening
        craft={craft}
        summary={content.summary}
        figures={craftFigures(craft, whole.total)}
        beside={
          content.hero ? (
            <CraftPhotograph hero={content.hero} />
          ) : (
            <CraftStory craft={craft} content={content} layout="beside" />
          )
        }
      />
      {content.hero ? <CraftStory craft={craft} content={content} layout="row" /> : null}
      <CraftPieces
        craft={craft}
        filters={state}
        sort={state.sort}
        catalogue={catalogue}
        whole={whole}
        others={others.map((row) => row.craft.name)}
      />
    </div>
  )
}
