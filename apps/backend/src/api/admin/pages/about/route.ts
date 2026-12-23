import type { About, AboutVersionAnswer, AboutVersionsDTO } from "@artisankatha/shared"
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { PAGES_MODULE } from "../../../../modules/pages"
import { readAboutVersions } from "../../../../modules/pages/about"
import type PagesModuleService from "../../../../modules/pages/service"
import { saveAboutWorkflow } from "../../../../workflows/pages/save-about"

// GET and POST /admin/pages/about, for Admin's About editor (ADR 0175): the saved versions, the live
// one first, and a save. The middleware has checked the body against the shared schema.

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse<AboutVersionsDTO>) {
  const pages = req.scope.resolve<PagesModuleService>(PAGES_MODULE)
  res.json({ versions: await readAboutVersions(pages) })
}

export async function POST(
  req: AuthenticatedMedusaRequest<About>,
  res: MedusaResponse<AboutVersionAnswer>
) {
  const { result } = await saveAboutWorkflow(req.scope).run({ input: req.validatedBody })
  res.json({ version: result })
}
