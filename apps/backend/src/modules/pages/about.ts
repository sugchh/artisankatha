import type { AboutVersionDTO } from "@artisankatha/shared"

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

/** About's saved versions, newest first, so the first is the live one. `take` limits how many. */
export async function readAboutVersions(
  pages: PagesModuleService,
  take?: number
): Promise<AboutVersionDTO[]> {
  const rows = await pages.listSavedVersions(
    { page: ABOUT_PAGE },
    { order: { saved_at: "DESC" }, ...(take !== undefined && { take }) }
  )
  return rows.map(aboutVersionOf)
}
