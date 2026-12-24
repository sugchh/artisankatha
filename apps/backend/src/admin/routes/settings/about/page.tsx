import { defineRouteConfig } from "@medusajs/admin-sdk"
import { Container, Tabs } from "@medusajs/ui"
import { useState } from "react"

import { Drawing } from "../../../components/about/drawing"
import { EditorHeader } from "../../../components/about/editor-header"
import { Photograph } from "../../../components/about/photograph"
import { SavedVersions } from "../../../components/about/saved-versions"
import { SCREENS, firstScreen, type Screen } from "../../../components/about/screens"
import { ShrunkToFit } from "../../../components/about/shrunk-to-fit"
import { LoadFailed, Loading } from "../../../components/about/window-parts"
import { Words } from "../../../components/about/words"
import { AskBeforeLeaving } from "../../../components/ask-before-leaving"
import { useAboutEditor } from "../../../lib/about-editor"

// Settings, About page: the About editor (ADR 0175). It draws the store's About page as a shopper
// sees it, at a laptop's width or a phone's. The operator types over any of its words where they
// stand, presses a photograph to change it, and one Save puts the whole page live.

const AboutEditorPage = () => {
  const { about, failed, trying, tryAgain, edit, changed, untold, save, saving } = useAboutEditor()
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
                      onChange={(change) =>
                        edit((now) => ({ ...now, photographs: change(now.photographs) }))
                      }
                    />
                  )}
                />
              </ShrunkToFit>
            ) : failed ? (
              <div className="px-6 py-4">
                <LoadFailed
                  sentence="The About page didn't load."
                  trying={trying}
                  onTryAgain={tryAgain}
                />
              </div>
            ) : (
              <Loading name="Loading the About page" />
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
