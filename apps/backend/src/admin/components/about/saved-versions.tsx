import type { About } from "@artisankatha/shared"
import { XMark } from "@medusajs/icons"
import { Button, Drawer, Heading, IconButton, StatusBadge, Text } from "@medusajs/ui"
import { useState } from "react"

import { useSavedVersions } from "../../lib/about-editor"
import { useAskToLeave } from "../../lib/leave"
import { whenOf } from "../../lib/order-operations"

/** The question before a version replaces changes that aren't saved. */
const BRING_BACK_QUESTION = {
  title: "Are you sure you want to bring back this version?",
  description: "You have unsaved changes that will be lost if you bring it back.",
  confirmText: "Bring back",
  cancelText: "Cancel",
}

/**
 * About's saved versions (ADR 0175): the button in the editor's bar, and the drawer it opens. Bring
 * back puts a version in the editor, and the store shows it once it is saved.
 */
export function SavedVersions({
  disabled,
  changed,
  onBringBack,
}: {
  disabled: boolean
  /** Whether the editor holds unsaved changes, which a version would replace. */
  changed: boolean
  onBringBack: (about: About) => void
}) {
  const [open, setOpen] = useState(false)
  const askToLeave = useAskToLeave()
  const bringBack = async (about: About, button: HTMLElement) => {
    // Medusa's question leaves the focus nowhere.
    if (!(await askToLeave(changed, BRING_BACK_QUESTION))) return button.focus()
    onBringBack(about)
    setOpen(false)
  }

  return (
    <Drawer open={open} onOpenChange={setOpen}>
      <Drawer.Trigger asChild>
        <Button size="small" variant="secondary" disabled={disabled}>
          Saved versions
        </Button>
      </Drawer.Trigger>
      <Drawer.Content aria-describedby={undefined}>
        {/* Drawer.Header's own close button has no name. */}
        <div className="border-ui-border-base flex items-center justify-between gap-x-4 border-b px-6 py-4">
          <Drawer.Title asChild>
            <Heading>Saved versions</Heading>
          </Drawer.Title>
          <Drawer.Close asChild>
            <IconButton size="small" variant="transparent" aria-label="Close">
              <XMark />
            </IconButton>
          </Drawer.Close>
        </div>
        <Drawer.Body className="overflow-y-auto p-0">
          <Versions onBringBack={bringBack} />
        </Drawer.Body>
      </Drawer.Content>
    </Drawer>
  )
}

/** The versions, newest first. The first is live, and there is nothing to bring back of it. */
function Versions({
  onBringBack,
}: {
  onBringBack: (about: About, button: HTMLElement) => Promise<void>
}) {
  const versions = useSavedVersions()
  if (versions.length === 0) {
    return (
      <Text size="small" leading="compact" className="text-ui-fg-subtle px-6 py-4">
        No version is saved yet.
      </Text>
    )
  }
  return (
    <ul className="divide-y">
      {versions.map(({ id, saved_at, content }, at) => (
        <li
          key={id}
          className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-6 py-4"
        >
          <div className="flex min-w-0 flex-1 basis-40 flex-col gap-y-1">
            <Text size="small" leading="compact" weight="plus" asChild>
              <time dateTime={saved_at}>{whenOf(saved_at)}</time>
            </Text>
            <Text size="small" leading="compact" className="text-ui-fg-subtle break-words">
              {content.words.greeting} {content.words.title}
            </Text>
          </div>
          {at === 0 ? (
            <StatusBadge color="green">Live</StatusBadge>
          ) : (
            <Button
              size="small"
              variant="secondary"
              className="shrink-0"
              aria-label={`Bring back the version of ${whenOf(saved_at)}`}
              onClick={(event) => void onBringBack(content, event.currentTarget)}
            >
              Bring back
            </Button>
          )}
        </li>
      ))}
    </ul>
  )
}
