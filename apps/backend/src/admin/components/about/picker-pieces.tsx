import type { AboutPhotograph } from "@artisankatha/shared"
import { FocusModal, Table, Text } from "@medusajs/ui"
import { useRef, useState } from "react"

import { useSmallCopy } from "../../lib/about-editor"
import { PIECES_ON_A_PAGE, useAboutPieces } from "../../lib/about-pieces"
import { LoadFailed, Loading } from "./window-parts"

/** The photographs of the pieces that one search finds, a page of 12 pieces at a time. */
export function PickerPieces({
  search,
  onChoose,
}: {
  search: string
  onChoose: (photograph: AboutPhotograph) => void
}) {
  const [page, setPage] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const smallCopyOf = useSmallCopy()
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
                        src={smallCopyOf(photograph)}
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
            <LoadFailed
              sentence="The pieces didn't load."
              trying={isFetching}
              onTryAgain={() => void refetch()}
            />
          ) : (
            <Loading name="Loading the pieces" />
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
