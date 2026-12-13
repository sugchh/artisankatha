import { isProductHandle, type CatalogProductDTO } from "@artisankatha/shared"
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { shownPieces } from "../../../../../modules/catalog/load"
import { productDto } from "../../../../../modules/catalog/resolver"

// GET /store/catalog/products/:handle: a piece's own page (ADR 0114). One read of the shown pieces,
// the backend's copy that the listings read, answers both the piece and its similar pieces. A
// handle that is unpublished, hidden by the publish gate, unknown or one the store's addresses
// refuse answers 404 alike, so nothing tells a hidden piece from a missing one.
export async function GET(req: MedusaRequest, res: MedusaResponse<CatalogProductDTO>) {
  const { handle } = req.params
  const pieces = isProductHandle(handle) ? await shownPieces(req.scope) : []
  const piece = pieces.find((candidate) => candidate.card.handle === handle)
  if (!piece) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Piece not found")
  res.json(productDto(piece, pieces))
}
