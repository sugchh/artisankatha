import type { LiveAboutDTO } from "@artisankatha/shared"
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { PAGES_MODULE } from "../../../../modules/pages"
import { readAboutVersions } from "../../../../modules/pages/about"
import type PagesModuleService from "../../../../modules/pages/service"

// GET /store/pages/about: what the live version of About holds, or null before the first save (ADR
// 0175). The storefront keeps the answer until a save drops its tag.
export async function GET(req: MedusaRequest, res: MedusaResponse<LiveAboutDTO>) {
  const pages = req.scope.resolve<PagesModuleService>(PAGES_MODULE)
  const [live] = await readAboutVersions(pages, 1)
  res.json({ about: live?.content ?? null })
}
