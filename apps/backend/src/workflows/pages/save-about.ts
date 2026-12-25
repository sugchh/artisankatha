import type { About } from "@artisankatha/shared"
import { WorkflowResponse, createWorkflow } from "@medusajs/framework/workflows-sdk"
import { acquireLockStep, releaseLockStep } from "@medusajs/medusa/core-flows"

import { checkPhotographsStep } from "./steps/check-photographs"
import { removeOldVersionsStep } from "./steps/remove-old-versions"
import { saveVersionStep } from "./steps/save-version"
import { tellStorefrontStep } from "./steps/tell-storefront"

/** The turn each save takes, so of two at once each finds the other's row whole. */
const PAGES_WRITE_LOCK = { key: "pages-write", timeout: 30, ttl: 120 } as const

/**
 * Saves a version of About, which is live at once, and answers it (ADR 0175). `about` is what the
 * shared AboutV1 took. The storefront is told last, once the versions are as they will stay, and the
 * answer says whether it was.
 */
export const saveAboutWorkflow = createWorkflow("save-about", function (about: About) {
  checkPhotographsStep(about.photographs)
  acquireLockStep(PAGES_WRITE_LOCK)
  const version = saveVersionStep(about)
  removeOldVersionsStep()
  releaseLockStep({ key: PAGES_WRITE_LOCK.key })
  const storefront_told = tellStorefrontStep()
  return new WorkflowResponse({ version, storefront_told })
})
