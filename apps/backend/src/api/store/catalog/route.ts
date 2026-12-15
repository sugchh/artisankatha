import type { CatalogQueryInput, CatalogResultDTO } from "@artisankatha/shared"
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { readCatalogue } from "../../../modules/catalog/load"
import { resolveCatalog } from "../../../modules/catalog/resolver"

// GET /store/catalog: one page of a listing, with its counts and its facets (ADR 0110). The
// middleware has checked the query against the shared CatalogQuery, so the route reads it filled
// in. The pieces and what sold lately come from the backend's copy in Redis, or one read of
// Postgres when there is no copy, and the resolver works the page out over them.
export async function GET(
  req: MedusaRequest<unknown, CatalogQueryInput>,
  res: MedusaResponse<CatalogResultDTO>
) {
  res.json(resolveCatalog(await readCatalogue(req.scope), req.validatedQuery))
}
