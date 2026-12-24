import { Button, Container, Heading, Tabs, Text } from "@medusajs/ui"
import type { ReactNode } from "react"

import { SCREENS } from "./screens"

/**
 * The About editor's one bar (ADR 0175), which stays at the top while the page scrolls under it: the
 * editor's name, what else it is given, the tabs of the two screens, and the one Save. Under them it
 * says when the store doesn't show what was saved. It stands inside the page's Tabs.
 */
export function EditorHeader({
  changed,
  untold,
  saving,
  onSave,
  children,
}: {
  changed: boolean
  /** Whether the storefront wasn't told of the last save, which Save then sends again. */
  untold: boolean
  saving: boolean
  onSave: () => void
  children: ReactNode
}) {
  return (
    <Container className="sticky top-0 z-10 flex flex-wrap items-center justify-end gap-x-4 gap-y-2 px-6 py-3">
      <Heading level="h1" className="mr-auto">
        About page
      </Heading>
      {children}
      <Tabs.List aria-label="Screen">
        {Object.entries(SCREENS).map(([screen, { name }]) => (
          <Tabs.Trigger key={screen} value={screen}>
            {name}
          </Tabs.Trigger>
        ))}
      </Tabs.List>
      <Button size="small" disabled={!changed && !untold} isLoading={saving} onClick={onSave}>
        Save
      </Button>
      {untold && (
        <Text role="alert" size="small" leading="compact" className="text-ui-fg-error basis-full">
          The About page is saved, but the store doesn't show it yet. Press Save again in a minute.
        </Text>
      )}
    </Container>
  )
}
