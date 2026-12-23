import { Container, Heading, Tabs } from "@medusajs/ui"

import { SCREENS } from "./screens"

/**
 * The About editor's one bar (ADR 0175), which stays at the top while the page scrolls under it: the
 * editor's name, and the tabs of the two screens. It stands inside the page's Tabs.
 */
export function EditorHeader() {
  return (
    <Container className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-6 py-3">
      <Heading level="h1">About page</Heading>
      <Tabs.List aria-label="Screen">
        {Object.entries(SCREENS).map(([screen, { name }]) => (
          <Tabs.Trigger key={screen} value={screen}>
            {name}
          </Tabs.Trigger>
        ))}
      </Tabs.List>
    </Container>
  )
}
