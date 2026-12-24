import type { AboutPhotograph } from "@artisankatha/shared"
import { XMark } from "@medusajs/icons"
import { FetchError } from "@medusajs/js-sdk"
import { Button, FocusModal, Heading, IconButton, Input, Text } from "@medusajs/ui"
import { useEffect, useRef, useState, type ChangeEvent } from "react"

import { photographId } from "../../lib/about-editor"
import { focusOn } from "../../lib/leave"
import { useAdminMutation } from "../../lib/mutation"
import { sdk } from "../../lib/sdk"
import { PickerPieces } from "./picker-pieces"

const SEARCH = "about-picker-search"
/** How long the typing has stopped before Medusa is asked, in ms. */
const PAUSE = 300

/** What the operator reads when an upload fails and nobody said why, such as past Caddy's limit. */
const NO_REASON = "The photograph didn't upload. Check that it is 10 MB or smaller, and try again."

/** Why an upload failed: the route's own sentence, if the answer held one. */
function reasonOf(error: Error): string {
  const unsaid =
    error instanceof TypeError ||
    (error instanceof FetchError && error.message === (error.statusText ?? ""))
  return unsaid ? NO_REASON : error.message
}

/**
 * The window where the operator chooses one of About's photographs: a piece's, which brings its alt
 * text, or a file of their own, which has none yet. Medusa's own Header draws a Close with no name,
 * so this writes that row itself.
 */
export function PhotographPicker({
  at,
  copiesAt,
  onChoose,
  onClose,
}: {
  at: number
  /** What goes before a photograph's address for its small copy. */
  copiesAt: string
  onChoose: (photograph: AboutPhotograph) => void
  onClose: () => void
}) {
  const [typed, setTyped] = useState("")
  const [search, setSearch] = useState("")
  useEffect(() => {
    const wait = setTimeout(() => setSearch(typed.trim()), PAUSE)
    return () => clearTimeout(wait)
  }, [typed])

  const file = useRef<HTMLInputElement>(null)
  const upload = useAdminMutation({
    mutationFn: (chosen: File) => sdk.admin.upload.create({ files: [chosen] }),
  })
  const uploadChosen = ({ target }: ChangeEvent<HTMLInputElement>) => {
    const chosen = target.files?.[0]
    // The same file chosen again, once it is mended, is a change too.
    target.value = ""
    if (!chosen) return
    // React Query calls this only while the picker is open, so a file that comes after another
    // photograph was chosen, or after the picker was closed, changes nothing.
    upload.mutate(chosen, {
      onSuccess: ({ files }) => onChoose({ url: files[0].url, alt: "" }),
    })
  }

  return (
    <FocusModal open onOpenChange={(open) => !open && onClose()}>
      <FocusModal.Content
        aria-describedby={undefined}
        onOpenAutoFocus={focusOn(SEARCH)}
        onCloseAutoFocus={focusOn(photographId(at))}
      >
        <div className="border-ui-border-base flex flex-col gap-y-3 border-b py-4">
          <div className="flex flex-wrap items-center justify-between gap-2 px-6">
            <FocusModal.Title asChild>
              <Heading level="h2">Choose a photograph</Heading>
            </FocusModal.Title>
            <div className="flex items-center gap-x-3">
              <Button
                size="small"
                variant="secondary"
                isLoading={upload.isPending}
                onClick={() => file.current?.click()}
              >
                Upload
              </Button>
              {/* Any image can be chosen, so that a HEIC reaches the route and its sentence. */}
              <input ref={file} type="file" accept="image/*" hidden onChange={uploadChosen} />
              <FocusModal.Close asChild>
                <IconButton size="small" variant="transparent" aria-label="Close">
                  <XMark />
                </IconButton>
              </FocusModal.Close>
            </div>
          </div>
          {upload.isPending && (
            <span role="status" className="sr-only">
              Uploading
            </span>
          )}
          {upload.isError && (
            <Text role="alert" size="small" leading="compact" className="text-ui-fg-error px-6">
              {reasonOf(upload.error)}
            </Text>
          )}
          <div className="mx-auto w-full max-w-[960px] px-6">
            <Input
              id={SEARCH}
              aria-label="Search pieces"
              placeholder="Search pieces"
              autoComplete="off"
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
            />
          </div>
        </div>
        {/* A new search is a new list, which starts at its first page. */}
        <PickerPieces key={search} search={search} copiesAt={copiesAt} onChoose={onChoose} />
      </FocusModal.Content>
    </FocusModal>
  )
}
