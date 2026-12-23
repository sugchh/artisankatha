import { CACHE_TAGS } from "@artisankatha/shared"
import { createStep } from "@medusajs/framework/workflows-sdk"

import { revalidateStorefront } from "../../../lib/storefront-revalidate"

// Asks the storefront to draw About again at its next visit, by dropping About's cache tag alone. The
// call warns and never throws, so a storefront that is down never undoes a save (ADR 0051).
export const tellStorefrontStep = createStep("tell-storefront-about", async () => {
  await revalidateStorefront([CACHE_TAGS.about])
})
