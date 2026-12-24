import { Button, Container, Heading, Tabs } from "@medusajs/ui"
import type { ReactNode } from "react"

import { SCREENS } from "./screens"

/**
 * The About editor's one bar (ADR 0175), which stays at the top while the page scrolls under it: the
 * editor's name, what else it is given, the tabs of the two screens, and the one Save. It stands
 * inside the page's Tabs.
 */
export function EditorHeader({
  changed,
  saving,
  onSave,
  children,
}: {
  changed: boolean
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
      <Button size="small" disabled={!changed} isLoading={saving} onClick={onSave}>
        Save
      </Button>
    </Container>
  )
}
