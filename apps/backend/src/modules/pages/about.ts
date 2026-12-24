import { AboutV1, type AboutVersionDTO } from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { PAGES_MODULE } from "."
import type PagesModuleService from "./service"
import type { SavedVersionRow } from "./service"

/** About's name in saved_version. */
export const ABOUT_PAGE = "about"

/** A saved version of About as the routes answer it. */
export const aboutVersionOf = ({ id, saved_at, content }: SavedVersionRow): AboutVersionDTO => ({
  id,
  saved_at: new Date(saved_at).toISOString(),
  content,
})

/** About's rows, newest first, whatever shape each has. */
export const listAboutRows = (pages: PagesModuleService): Promise<SavedVersionRow[]> =>
  pages.listSavedVersions({ page: ABOUT_PAGE }, { order: { saved_at: "DESC" } })

/**
 * About's saved versions, newest first, so the first is the live one, on the store as in the editor.
 * A row whose shape the store no longer reads, such as another release's, is no version: it is left
 * out, and a line in the log names it.
 */
export async function readAboutVersions(container: MedusaContainer): Promise<AboutVersionDTO[]> {
  const rows = await listAboutRows(container.resolve<PagesModuleService>(PAGES_MODULE))
  return rows.flatMap((row) => {
    const { data, error } = AboutV1.safeParse(row.content)
    if (data) return [{ ...aboutVersionOf(row), content: data }]
    const problems = error.issues.map(({ path, message }) => `${path.join(".")}: ${message}`)
    container
      .resolve(ContainerRegistrationKeys.LOGGER)
      .warn(`about version left out: version_id=${row.id} ${problems.join("; ")}`)
    return []
  })
}
