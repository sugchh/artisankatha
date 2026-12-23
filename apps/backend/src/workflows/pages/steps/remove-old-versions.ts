import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { PAGES_MODULE } from "../../../modules/pages"
import { ABOUT_PAGE, readAboutVersions } from "../../../modules/pages/about"
import type PagesModuleService from "../../../modules/pages/service"

/** How many saves of a page are kept, the live one among them. */
const KEPT = 10

// Deletes every version of About older than its last 10: one after an 11th save, and more if a
// backend stopped between a save's two writes. The step's undo makes the rows again, each under its
// own id and time.
export const removeOldVersionsStep = createStep(
  "remove-old-versions",
  async (_: void, { container }) => {
    const pages = container.resolve<PagesModuleService>(PAGES_MODULE)
    const old = (await readAboutVersions(pages)).slice(KEPT)
    if (old.length > 0) await pages.deleteSavedVersions(old.map(({ id }) => id))
    return new StepResponse(undefined, old)
  },
  async (old, { container }) => {
    if (!old || old.length === 0) return
    await container.resolve<PagesModuleService>(PAGES_MODULE).createSavedVersions(
      old.map(({ id, saved_at, content }) => ({
        id,
        page: ABOUT_PAGE,
        content,
        saved_at: new Date(saved_at),
      }))
    )
  }
)
