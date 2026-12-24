import type { LiveAboutDTO } from "@artisankatha/shared"
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { readAboutVersions } from "../../../../modules/pages/about"

// GET /store/pages/about: what the live version of About holds, or null before the first save (ADR
// 0175). The storefront keeps the answer for an hour, or until a save drops its tag.
export async function GET(req: MedusaRequest, res: MedusaResponse<LiveAboutDTO>) {
  const [live] = await readAboutVersions(req.scope)
  res.json({ about: live?.content ?? null })
}
