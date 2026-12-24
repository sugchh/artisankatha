import type { AboutPhotograph } from "@artisankatha/shared"
import { Spinner } from "@medusajs/icons"
import { Button, FocusModal, Table, Text } from "@medusajs/ui"
import { useRef, useState } from "react"

import { PIECES_ON_A_PAGE, useAboutPieces } from "../../lib/about-pieces"

/** The photographs of the pieces that one search finds, a page of 12 pieces at a time. */
export function PickerPieces({
  search,
  copiesAt,
  onChoose,
}: {
  search: string
  copiesAt: string
  onChoose: (photograph: AboutPhotograph) => void
}) {
  const [page, setPage] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const { data, isError, isFetching, isPlaceholderData, refetch } = useAboutPieces(search, page)
  const pages = Math.ceil((data?.count ?? 0) / PIECES_ON_A_PAGE)
  const turnTo = (next: number) => {
    setPage(next)
    list.current?.scrollTo({ top: 0 })
  }
  return (
    <>
      <FocusModal.Body ref={list} className="overflow-y-auto">
        <div className="mx-auto max-w-[960px] p-6">
          {data && data.photographs.length > 0 ? (
            <ul
              aria-label="Photographs"
              aria-busy={isPlaceholderData}
              className="grid grid-cols-3 gap-4 transition-opacity aria-busy:opacity-50 aria-busy:delay-200 md:grid-cols-5"
            >
              {data.photographs.map(({ id, title, position, photograph }) => (
                <li key={id}>
                  <button
                    type="button"
                    className="focus-visible:shadow-borders-focus group flex w-full flex-col gap-y-2 rounded-lg text-left outline-none"
                    onClick={() => onChoose(photograph)}
                  >
                    <span className="bg-ui-bg-subtle shadow-elevation-card-rest group-hover:shadow-elevation-card-hover block aspect-[4/5] w-full overflow-hidden rounded-lg">
                      <img
                        src={copiesAt + photograph.url}
                        alt={photograph.alt || `Photograph ${position}`}
                        loading="lazy"
                        draggable={false}
                        className="size-full object-cover"
                      />
                    </span>
                    <Text
                      as="span"
                      size="xsmall"
                      leading="compact"
                      className="text-ui-fg-subtle w-full truncate"
                    >
                      {title}
                    </Text>
                  </button>
                </li>
              ))}
            </ul>
          ) : data ? (
            <Text role="status" size="small" className="text-ui-fg-subtle">
              {data.count > 0
                ? "These pieces have no photographs."
                : search
                  ? "No piece has that name."
                  : "The store has no pieces yet."}
            </Text>
          ) : isError ? (
            <div className="flex flex-col items-start gap-y-4">
              <Text role="alert" size="small" leading="compact" className="text-ui-fg-error">
                The pieces didn't load.
              </Text>
              <Button
                size="small"
                variant="secondary"
                isLoading={isFetching}
                onClick={() => void refetch()}
              >
                Try again
              </Button>
            </div>
          ) : (
            <div role="status" className="flex h-64 items-center justify-center">
              <Spinner className="text-ui-fg-subtle animate-spin" aria-hidden />
              <span className="sr-only">Loading the pieces</span>
            </div>
          )}
        </div>
      </FocusModal.Body>
      {data && (
        <FocusModal.Footer className="p-0">
          <Table.Pagination
            className="flex-wrap whitespace-nowrap [&>div]:flex-wrap"
            count={data.count}
            pageSize={PIECES_ON_A_PAGE}
            pageIndex={page}
            pageCount={pages}
            canPreviousPage={page > 0}
            canNextPage={page < pages - 1}
            previousPage={() => turnTo(page - 1)}
            nextPage={() => turnTo(page + 1)}
            translations={{
              of: "of",
              results: "pieces",
              pages: "pages",
              prev: "Previous",
              next: "Next",
            }}
          />
        </FocusModal.Footer>
      )}
    </>
  )
}
