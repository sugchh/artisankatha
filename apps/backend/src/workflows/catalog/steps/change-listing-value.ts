import { wordsProblem, type ChangeListingValueOutput, type OwnValue } from "@artisankatha/shared"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { CATALOG_MODULE } from "../../../modules/catalog"
import { findOwnValue, ownValueOf } from "../../../modules/catalog/listing-values"
import type CatalogModuleService from "../../../modules/catalog/service"

type Undo = Pick<OwnValue, "words" | "retired"> & { id: string }

// Changes a value's words, retires it or brings it back. New words keep the rules a new value's
// keep. The step's undo puts back what the value was.
export const changeListingValueStep = createStep(
  "change-listing-value",
  async ({ key, change }: { key: string; change: ChangeListingValueOutput }, { container }) => {
    const { value, others } = await findOwnValue(
      container.resolve(ContainerRegistrationKeys.QUERY),
      key
    )
    const problem =
      change.words === undefined ? null : wordsProblem({ ...value, words: change.words }, others)
    if (problem) throw new MedusaError(MedusaError.Types.INVALID_DATA, problem)
    const catalog = container.resolve<CatalogModuleService>(CATALOG_MODULE)
    const row = await catalog.updateListingValues({ id: key, ...change })
    return new StepResponse<OwnValue, Undo>(ownValueOf(row), {
      id: key,
      words: value.words,
      retired: value.retired,
    })
  },
  async (undo, { container }) => {
    if (!undo) return
    await container.resolve<CatalogModuleService>(CATALOG_MODULE).updateListingValues(undo)
  }
)
