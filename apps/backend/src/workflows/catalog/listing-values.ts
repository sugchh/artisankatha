import type { ChangeListingValueOutput, NewValue } from "@artisankatha/shared"
import { WorkflowResponse, createWorkflow, when } from "@medusajs/framework/workflows-sdk"
import { acquireLockStep, releaseLockStep } from "@medusajs/medusa/core-flows"

import { CATALOG_WRITE_LOCK } from "./lock"
import { addListingValueStep } from "./steps/add-listing-value"
import { changeListingValueStep } from "./steps/change-listing-value"
import { deleteListingValueStep } from "./steps/delete-listing-value"
import { refreshCatalogueStep } from "./steps/refresh-catalogue"

// The three ways the list of the store's own values changes (ADR 0122). Each takes the lock a save
// of a piece's facts takes, so no save can name a value while it is being deleted, and two values
// can't take the same words. Only new words reach a shopper: then the catalogue's copy is forgotten
// and the storefront told, so every page shows them at its next request. Adding, retiring or
// deleting a value changes no page.

export const addListingValueWorkflow = createWorkflow(
  "add-listing-value",
  function (value: NewValue) {
    acquireLockStep(CATALOG_WRITE_LOCK)
    const added = addListingValueStep(value)
    releaseLockStep({ key: CATALOG_WRITE_LOCK.key })
    return new WorkflowResponse(added)
  }
)

export const changeListingValueWorkflow = createWorkflow(
  "change-listing-value",
  function (input: { key: string; change: ChangeListingValueOutput }) {
    acquireLockStep(CATALOG_WRITE_LOCK)
    const changed = changeListingValueStep(input)
    releaseLockStep({ key: CATALOG_WRITE_LOCK.key })
    when("new-words", { input }, ({ input }) => input.change.words !== undefined).then(() => {
      refreshCatalogueStep()
    })
    return new WorkflowResponse(changed)
  }
)

export const deleteListingValueWorkflow = createWorkflow(
  "delete-listing-value",
  function (input: { key: string }) {
    acquireLockStep(CATALOG_WRITE_LOCK)
    deleteListingValueStep(input)
    releaseLockStep({ key: CATALOG_WRITE_LOCK.key })
  }
)
