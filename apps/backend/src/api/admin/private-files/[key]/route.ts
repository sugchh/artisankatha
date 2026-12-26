import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError, Modules } from "@medusajs/framework/utils"

import { isPrivateFile, privateFileName } from "../../../../lib/private-files"

// GET /admin/private-files/:key, which Admin's notice of an export links (ADR 0214): the file, for the
// browser to save. Medusa asks for a signed-in Admin user before it runs. No cache on the way keeps the
// answer, Cloudflare's before Admin included.
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const key = req.params.key!
  if (!isPrivateFile(key)) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Admin has no such file")
  }
  const contents = await req.scope.resolve(Modules.FILE).getAsBuffer(key)
  res.set("Cache-Control", "no-store").attachment(privateFileName(key)).send(contents)
}
