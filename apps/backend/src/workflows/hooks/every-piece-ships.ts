import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { StepResponse } from "@medusajs/framework/workflows-sdk"
import { createProductsWorkflow, updateProductsWorkflow } from "@medusajs/medusa/core-flows"

/** A piece's link to the shipping profile it is sent by. */
type ProfileLink = {
  [Modules.PRODUCT]: { product_id: string }
  [Modules.FULFILLMENT]: { shipping_profile_id: string }
}

/**
 * Puts each piece that has no shipping profile on the store's default one, and answers the links it
 * made, so that a failure later in the workflow takes them back. A piece with no profile goes on a
 * cart that needs no delivery, and Admin has no parcel to send for its order (ADR 0099).
 */
async function giveDefaultProfile(
  { products }: { products: readonly { id: string }[] },
  { container }: { container: MedusaContainer }
): Promise<StepResponse<undefined, ProfileLink[]>> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: pieces } = await query.graph({
    entity: "product",
    fields: ["id", "shipping_profile.id"],
    filters: { id: products.map(({ id }) => id) },
  })
  const without = pieces.filter(({ shipping_profile }) => !shipping_profile)
  if (without.length === 0) return new StepResponse(undefined, [])

  const fulfillment = container.resolve(Modules.FULFILLMENT)
  const [profile] = await fulfillment.listShippingProfiles({ type: "default" })
  if (!profile) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "The store has no default shipping profile.")
  }
  const links: ProfileLink[] = without.map(({ id }) => ({
    [Modules.PRODUCT]: { product_id: id },
    [Modules.FULFILLMENT]: { shipping_profile_id: profile.id },
  }))
  await container.resolve(ContainerRegistrationKeys.LINK).create(links)
  return new StepResponse(undefined, links)
}

/** Takes back the links that a failed workflow made. */
async function takeBack(
  links: ProfileLink[] | undefined,
  { container }: { container: MedusaContainer }
) {
  if (links?.length) await container.resolve(ContainerRegistrationKeys.LINK).dismiss(links)
}

// Admin makes and edits a piece through these two workflows, and so does an import.
createProductsWorkflow.hooks.productsCreated(giveDefaultProfile, takeBack)
updateProductsWorkflow.hooks.productsUpdated(giveDefaultProfile, takeBack)
