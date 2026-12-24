import { defineRouteConfig } from "@medusajs/admin-sdk"
import { Spinner } from "@medusajs/icons"
import { Button, Container, Tabs, Text } from "@medusajs/ui"
import { useState } from "react"

import { Drawing } from "../../../components/about/drawing"
import { EditorHeader } from "../../../components/about/editor-header"
import { Photograph } from "../../../components/about/photograph"
import { SavedVersions } from "../../../components/about/saved-versions"
import { SCREENS, firstScreen, type Screen } from "../../../components/about/screens"
import { ShrunkToFit } from "../../../components/about/shrunk-to-fit"
import { Words } from "../../../components/about/words"
import { AskBeforeLeaving } from "../../../components/ask-before-leaving"
import { useAboutEditor } from "../../../lib/about-editor"

// Settings, About page: the About editor (ADR 0175). It draws the store's About page as a shopper
// sees it, at a laptop's width or a phone's. The operator types over any of its words where they
// stand, presses a photograph to change it, and one Save puts the whole page live.

const AboutEditorPage = () => {
  const { about, copiesAt, failed, trying, tryAgain, edit, changed, untold, save, saving } =
    useAboutEditor()
  const [shown, setShown] = useState(firstScreen)

  return (
    <Tabs
      value={shown}
      onValueChange={(screen) => setShown(screen as Screen)}
      className="isolate flex flex-col gap-y-3"
    >
      <AskBeforeLeaving changed={changed} />
      <EditorHeader changed={changed} untold={untold} saving={saving} onSave={save}>
        <SavedVersions
          disabled={!about || saving}
          changed={changed}
          onBringBack={(version) => edit(() => version)}
        />
      </EditorHeader>
      {(Object.keys(SCREENS) as Screen[]).map((screen) => (
        <Tabs.Content key={screen} value={screen} asChild>
          <Container className="bg-ui-bg-subtle focus-visible:shadow-borders-focus overflow-hidden p-0">
            {about ? (
              <ShrunkToFit width={SCREENS[screen].width}>
                <Drawing
                  screen={screen}
                  words={(place) => (
                    <Words
                      place={place}
                      words={about.words[place]}
                      onChange={(words) =>
                        edit((now) => ({ ...now, words: { ...now.words, [place]: words } }))
                      }
                    />
                  )}
                  photograph={(at) => (
                    <Photograph
                      at={at}
                      photograph={about.photographs[at] ?? null}
                      copiesAt={copiesAt}
                      onChange={(change) =>
                        edit((now) => ({ ...now, photographs: change(now.photographs) }))
                      }
                    />
                  )}
                />
              </ShrunkToFit>
            ) : failed ? (
              <div className="flex flex-col items-start gap-y-4 px-6 py-4">
                <Text role="alert" size="small" leading="compact" className="text-ui-fg-error">
                  The About page didn't load.
                </Text>
                <Button size="small" variant="secondary" isLoading={trying} onClick={tryAgain}>
                  Try again
                </Button>
              </div>
            ) : (
              <div role="status" className="flex h-64 items-center justify-center">
                <Spinner className="animate-spin text-ui-fg-subtle" aria-hidden />
                <span className="sr-only">Loading the About page</span>
              </div>
            )}
          </Container>
        </Tabs.Content>
      ))}
    </Tabs>
  )
}

export const config = defineRouteConfig({ label: "About page" })

export const handle = { breadcrumb: () => "About page" }

export default AboutEditorPage
