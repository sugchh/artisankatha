import { wordsProblem, type NewValue, type OwnValue } from "@artisankatha/shared"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { CATALOG_MODULE } from "../../../modules/catalog"
import { ownValueOf, readOwnValues } from "../../../modules/catalog/listing-values"
import type CatalogModuleService from "../../../modules/catalog/service"

// Adds a value of the store's own, unless its words are taken or claim what the value doesn't stand
// behind. The step's undo deletes the row it made.
export const addListingValueStep = createStep(
  "add-listing-value",
  async (value: NewValue, { container }) => {
    const others = await readOwnValues(container.resolve(ContainerRegistrationKeys.QUERY))
    const problem = wordsProblem(value, others)
    if (problem) throw new MedusaError(MedusaError.Types.INVALID_DATA, problem)
    const catalog = container.resolve<CatalogModuleService>(CATALOG_MODULE)
    const row = await catalog.createListingValues(value)
    return new StepResponse<OwnValue, string>(ownValueOf(row), row.id)
  },
  async (id, { container }) => {
    if (!id) return
    await container.resolve<CatalogModuleService>(CATALOG_MODULE).deleteListingValues(id)
  }
)
