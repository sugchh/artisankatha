import type { ListingValueDTO, ValueField } from "@artisankatha/shared"
import {
  ArchiveBox,
  ArrowUturnLeft,
  EllipsisHorizontal,
  PencilSquare,
  Trash,
} from "@medusajs/icons"
import { Badge, Button, Container, DropdownMenu, Heading, IconButton, Text } from "@medusajs/ui"

import { capitalised } from "../../lib/listing-form"
import { FIELDS, behaviourOf, builtInWords, onPieces } from "../../lib/listing-values"

// One fact's list on the Listing values page (ADR 0122): the built-in values in a line, so the
// operator sees what is there before adding, then the store's own, each with what it behaves as, how
// many pieces have it and what can be done to it. A value that a piece has can't be deleted, so
// its menu says how many do in place of offering it.

// The buttons that take the focus back when a form over the page closes.
export const addIdOf = (field: ValueField) => `lv-add-${field}`
export const menuIdOf = (value: Pick<ListingValueDTO, "key">) => `lv-menu-${value.key}`

export type ValueAction = "rename" | "retire" | "bring back" | "delete"

function ValueMenu({
  value,
  busy,
  onAction,
}: {
  value: ListingValueDTO
  busy: boolean
  onAction: (action: ValueAction) => void
}) {
  return (
    <DropdownMenu>
      <DropdownMenu.Trigger asChild>
        <IconButton
          size="small"
          variant="transparent"
          id={menuIdOf(value)}
          className="shrink-0"
          aria-label={`Actions for ${value.words}`}
        >
          <EllipsisHorizontal />
        </IconButton>
      </DropdownMenu.Trigger>
      <DropdownMenu.Content align="end">
        <DropdownMenu.Item className="gap-x-2" disabled={busy} onSelect={() => onAction("rename")}>
          <PencilSquare className="text-ui-fg-subtle" />
          Change its words
        </DropdownMenu.Item>
        {value.retired ? (
          <DropdownMenu.Item
            className="gap-x-2"
            disabled={busy}
            onSelect={() => onAction("bring back")}
          >
            <ArrowUturnLeft className="text-ui-fg-subtle" />
            Bring back
          </DropdownMenu.Item>
        ) : (
          <DropdownMenu.Item
            className="gap-x-2"
            disabled={busy}
            onSelect={() => onAction("retire")}
          >
            <ArchiveBox className="text-ui-fg-subtle" />
            Retire
          </DropdownMenu.Item>
        )}
        <DropdownMenu.Separator />
        <DropdownMenu.Item
          className="gap-x-2"
          disabled={busy || value.pieces > 0}
          onSelect={() => onAction("delete")}
        >
          <Trash className="text-ui-fg-subtle" />
          Delete
          {value.pieces > 0 ? (
            <DropdownMenu.Hint className="tracking-normal">
              {onPieces(value.pieces).toLowerCase()}
            </DropdownMenu.Hint>
          ) : null}
        </DropdownMenu.Item>
      </DropdownMenu.Content>
    </DropdownMenu>
  )
}

export function ValueSection({
  field,
  values,
  loading,
  busy,
  onAdd,
  onAction,
}: {
  field: ValueField
  values: readonly ListingValueDTO[]
  loading: boolean
  busy: boolean
  onAdd: () => void
  onAction: (value: ListingValueDTO, action: ValueAction) => void
}) {
  const { title, one } = FIELDS[field]
  const heading = `listing-values-${field}`
  return (
    <Container role="region" aria-labelledby={heading} className="divide-y p-0">
      <div className="flex items-center justify-between gap-x-4 px-6 py-4">
        <Heading level="h2" id={heading}>
          {title}
        </Heading>
        <Button
          size="small"
          variant="secondary"
          disabled={loading}
          id={addIdOf(field)}
          aria-label={`Add a ${one}`}
          onClick={onAdd}
        >
          Add
        </Button>
      </div>
      <div className="px-6 py-4">
        <Text size="small" leading="compact" className="text-ui-fg-subtle">
          Built in: {builtInWords(field)}.
        </Text>
      </div>
      {values.length === 0 ? (
        <div className="px-6 py-4">
          <Text size="small" leading="compact" className="text-ui-fg-subtle">
            {loading ? "Loading" : "None of your own yet."}
          </Text>
        </div>
      ) : (
        <ul aria-labelledby={heading} className="divide-y">
          {values.map((value) => (
            <li key={value.key} className="flex items-center justify-between gap-x-4 px-6 py-4">
              <div className="flex min-w-0 flex-col gap-y-1">
                <div className="flex flex-wrap items-center gap-x-2">
                  <Text
                    size="small"
                    leading="compact"
                    weight="plus"
                    className="min-w-0 break-words"
                  >
                    {capitalised(value.words)}
                  </Text>
                  {value.retired ? <Badge size="2xsmall">Retired</Badge> : null}
                </div>
                <Text size="small" leading="compact" className="text-ui-fg-subtle">
                  {behaviourOf(value)}. {onPieces(value.pieces)}.
                </Text>
              </div>
              <ValueMenu value={value} busy={busy} onAction={(action) => onAction(value, action)} />
            </li>
          ))}
        </ul>
      )}
    </Container>
  )
}
