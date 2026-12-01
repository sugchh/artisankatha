import type { UrlObject } from "node:url"

import {
  Pagination,
  PaginationContent,
  PaginationCurrent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from "@/components/ui/pagination"
import { pageWindow } from "@/lib/listing"

/**
 * A listing's pages, under its grid. From 768 px one centred row: Previous, the page numbers with
 * the current one marked, then Next, each of the two drawn unavailable at its end. Below 768 px,
 * "Page 2 of 4" over the steps that have somewhere to go, which share the row. `hrefFor` writes
 * the address of a page, so the listing keeps the rest of its state.
 */
export function ListingPagination({
  page,
  pageCount,
  hrefFor,
}: {
  page: number
  pageCount: number
  hrefFor: (page: number) => UrlObject
}) {
  // A step with a page to go to fills its share of a phone's row; one without shows from 768 px.
  const step = (available: boolean) => (available ? "flex-1 md:flex-none" : "hidden md:inline-flex")
  return (
    <Pagination className="mt-12 justify-center gap-y-3">
      <p className="w-full text-center text-small text-dust md:hidden">
        Page {page} of {pageCount}
      </p>
      <PaginationPrevious href={page > 1 ? hrefFor(page - 1) : null} className={step(page > 1)} />
      <PaginationContent className="hidden md:flex">
        {pageWindow(page, pageCount).map((item, index) =>
          item === "gap" ? (
            <PaginationEllipsis key={`gap-${index}`} />
          ) : (
            <PaginationItem key={item}>
              {item === page ? (
                <PaginationCurrent>{item}</PaginationCurrent>
              ) : (
                <PaginationLink href={hrefFor(item)} aria-label={`Page ${item}`}>
                  {item}
                </PaginationLink>
              )}
            </PaginationItem>
          )
        )}
      </PaginationContent>
      <PaginationNext
        href={page < pageCount ? hrefFor(page + 1) : null}
        className={step(page < pageCount)}
      />
    </Pagination>
  )
}
