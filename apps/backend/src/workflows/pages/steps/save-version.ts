import type { About, AboutVersionDTO } from "@artisankatha/shared"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { PAGES_MODULE } from "../../../modules/pages"
import { ABOUT_PAGE, aboutVersionOf } from "../../../modules/pages/about"
import type PagesModuleService from "../../../modules/pages/service"

// Writes the row that makes a version of About the live one. The step's undo deletes it.
export const saveVersionStep = createStep(
  "save-version",
  async (content: About, { container }) => {
    const pages = container.resolve<PagesModuleService>(PAGES_MODULE)
    const row = await pages.createSavedVersions({ page: ABOUT_PAGE, content, saved_at: new Date() })
    return new StepResponse<AboutVersionDTO, string>(aboutVersionOf(row), row.id)
  },
  async (id, { container }) => {
    if (!id) return
    await container.resolve<PagesModuleService>(PAGES_MODULE).deleteSavedVersions(id)
  }
)
