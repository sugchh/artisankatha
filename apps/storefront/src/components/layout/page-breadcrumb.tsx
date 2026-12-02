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

/**
 * A page's trail: the pages above it as links, the nearest last, then the page itself as the
 * current item. On a phone the nearest parent alone, as the way back. A page whose h1 already
 * names it, such as a piece's, passes no `page`: its trail ends at its parent, with no chevron
 * after the last link.
 */
export function PageBreadcrumb({ trail, page }: { trail: readonly Crumb[]; page?: Crumb }) {
  const parent = trail.at(-1)
  return (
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
  )
}
