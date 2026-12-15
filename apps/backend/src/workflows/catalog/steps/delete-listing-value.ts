import type { OwnValue } from "@artisankatha/shared"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { CATALOG_MODULE } from "../../../modules/catalog"
import { countPieces, findOwnValue } from "../../../modules/catalog/listing-values"
import type CatalogModuleService from "../../../modules/catalog/service"

// Deletes a value no piece has. One that a piece has stays, since the piece's facts name it: the
// operator retires it instead. The step's undo makes the row again, under the same id.
export const deleteListingValueStep = createStep(
  "delete-listing-value",
  async ({ key }: { key: string }, { container }) => {
    const query = container.resolve(ContainerRegistrationKeys.QUERY)
    const { value } = await findOwnValue(query, key)
    const pieces = (await countPieces(query)).get(value.key) ?? 0
    if (pieces > 0) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `${pieces === 1 ? "1 piece has" : `${pieces} pieces have`} "${value.words}", so it can't be deleted. Retire it instead.`
      )
    }
    await container.resolve<CatalogModuleService>(CATALOG_MODULE).deleteListingValues(key)
    return new StepResponse<void, OwnValue>(undefined, value)
  },
  async (value, { container }) => {
    if (!value) return
    const { key, ...row } = value
    await container
      .resolve<CatalogModuleService>(CATALOG_MODULE)
      .createListingValues({ ...row, id: key })
  }
)
