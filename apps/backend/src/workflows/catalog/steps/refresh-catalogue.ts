import { CACHE_TAGS } from "@artisankatha/shared"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { refreshCatalogue } from "../../../modules/catalog/load"

// A save of a piece's facts emits none of Medusa's events, so the subscriber never hears it. The
// workflow's last step does the subscriber's work itself, before the route answers: the backend
// forgets its copy of the pieces, then the storefront drops its catalog tag (ADR 0110). Neither
// throws, so a Redis or a storefront that is down never undoes a save.
export const refreshCatalogueStep = createStep(
  "refresh-catalogue",
  async (_: void, { container }) => {
    await refreshCatalogue(container, [CACHE_TAGS.catalog])
    return new StepResponse(undefined)
  }
)
