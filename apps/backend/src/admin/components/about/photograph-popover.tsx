import { ABOUT_ALT_LIMIT, ABOUT_PHOTOGRAPH_COUNT, type AboutPhotograph } from "@artisankatha/shared"
import { Button, Popover, Textarea } from "@medusajs/ui"

import { Field } from "../field"

const ALT_TEXT = "about-alt-text"

/**
 * What a press on one of About's photographs opens: its alt text, which is About's alone, Replace,
 * and a move to the place before it or after it. An empty frame has no alt text to write.
 */
export function PhotographPopover({
  at,
  photograph,
  onAltText,
  onReplace,
  onMove,
  onCloseAutoFocus,
}: {
  at: number
  photograph: AboutPhotograph | null
  onAltText: (alt: string) => void
  onReplace: () => void
  onMove: (to: number) => void
  onCloseAutoFocus: (event: Event) => void
}) {
  const moves = [
    { way: "Earlier", to: at - 1 },
    { way: "Later", to: at + 1 },
  ]
  return (
    <Popover.Content
      aria-label={`Photograph ${at + 1}`}
      collisionPadding={8}
      onCloseAutoFocus={onCloseAutoFocus}
      className="flex w-72 max-w-[calc(100vw-16px)] flex-col gap-y-3 overflow-y-auto p-4"
    >
      <Field id={ALT_TEXT} label="Alt text">
        {(aria) => (
          <Textarea
            id={ALT_TEXT}
            rows={3}
            maxLength={ABOUT_ALT_LIMIT}
            disabled={!photograph}
            value={photograph?.alt ?? ""}
            // It is one line, however many it takes here: Enter adds nothing, and a paste's lines join.
            onKeyDown={(event) => event.key === "Enter" && event.preventDefault()}
            onChange={(event) => onAltText(event.target.value.replace(/\s*[\r\n]+\s*/g, " "))}
            {...aria}
          />
        )}
      </Field>
      <div className="flex flex-wrap gap-2">
        <Popover.Close asChild>
          <Button size="small" variant="secondary" onClick={onReplace}>
            Replace
          </Button>
        </Popover.Close>
        {moves.map(({ way, to }) => (
          <Popover.Close key={way} asChild>
            <Button
              size="small"
              variant="transparent"
              disabled={to < 0 || to >= ABOUT_PHOTOGRAPH_COUNT}
              onClick={() => onMove(to)}
            >
              {way}
            </Button>
          </Popover.Close>
        ))}
      </div>
    </Popover.Content>
  )
}
