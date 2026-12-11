import type { Crumb } from "@/components/layout/navigation"
import {
  Breadcrumb,
  BreadcrumbBack,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb"
import { env } from "@/lib/env"
import { breadcrumbJsonLd, JsonLd } from "@/lib/seo/json-ld"

/**
 * A page's trail: the pages above it as links, the nearest last, then the page itself as the
 * current item. On a phone the nearest parent alone, as the way back. A page whose h1 already
 * names it, such as a piece's, passes no `page`: its trail ends at its parent, with no chevron
 * after the last link. After the landmark, the same steps as a BreadcrumbList, so the trail a
 * shopper reads and the one a search engine reads are one list (ADR 0104).
 */
export function PageBreadcrumb({ trail, page }: { trail: readonly Crumb[]; page?: Crumb }) {
  const parent = trail.at(-1)
  const steps = page ? [...trail, page] : trail
  return (
    <>
      <Breadcrumb>
        <BreadcrumbList>
          {trail.map((crumb) => (
            <BreadcrumbItem key={crumb.path}>
              <BreadcrumbLink href={{ pathname: crumb.path }}>{crumb.name}</BreadcrumbLink>
              {page || crumb !== parent ? <BreadcrumbSeparator /> : null}
            </BreadcrumbItem>
          ))}
          {page ? <BreadcrumbPage>{page.name}</BreadcrumbPage> : null}
        </BreadcrumbList>
        {parent ? (
          <BreadcrumbBack href={{ pathname: parent.path }}>{parent.name}</BreadcrumbBack>
        ) : null}
      </Breadcrumb>
      <JsonLd data={breadcrumbJsonLd(steps, env().public.siteUrl)} />
    </>
  )
}
