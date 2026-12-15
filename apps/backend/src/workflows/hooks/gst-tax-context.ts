import type { GstRateClass } from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { StepResponse } from "@medusajs/framework/workflows-sdk"
import { updateTaxLinesWorkflow, upsertTaxLinesWorkflow } from "@medusajs/medusa/core-flows"

import { findWarehouse } from "../../lib/warehouse"
import {
  GST_CONTEXT_KEY,
  piecePricePaise,
  type CartLine,
  type GstTaxContext,
} from "../../modules/gst/context"

// The facts the `gst` provider needs for a cart (ADR 0117), added to Medusa's tax calculation
// through the setTaxLineContext hook of both cart tax workflows: updateTaxLinesWorkflow taxes the
// whole cart again (a new delivery state), upsertTaxLinesWorkflow the lines a change touched. The
// provider can't query other modules, so this reads the warehouse's state and, for every line of
// the cart, the piece's rate class and one piece's price after the line's discount: delivery
// follows the highest rate among them, even when only the delivery changed. Without a delivery
// state nothing is charged, so a bag with no address yet costs one read here.

/** What the hook reads of a cart: the delivery state, and each line with its piece's class. */
type TaxCart = {
  shipping_address: { province: string | null } | null
  items: (CartLine & {
    product: { product_details: { gst_rate_class: GstRateClass | null } | null } | null
  })[]
}

async function setGstTaxContext(
  { cart }: Readonly<{ cart: Readonly<{ id: string }> }>,
  { container }: Readonly<{ container: MedusaContainer }>
): Promise<StepResponse<{ [GST_CONTEXT_KEY]: GstTaxContext } | undefined>> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "cart",
    fields: [
      "shipping_address.province",
      "items.id",
      "items.quantity",
      "items.unit_price",
      "items.adjustments.amount",
      "items.adjustments.is_tax_inclusive",
      "items.product.product_details.gst_rate_class",
    ],
    filters: { id: cart.id },
  })
  // Medusa writes this answer's types when its dev server runs, and a fresh clone has none.
  const found = data[0] as TaxCart | undefined
  if (!found?.shipping_address?.province) return new StepResponse(undefined)

  const stockProvince = (await findWarehouse(query))?.address.province
  if (!stockProvince) {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      "The warehouse has no state, so the place of supply can't be compared with it"
    )
  }
  return new StepResponse({
    [GST_CONTEXT_KEY]: {
      stock_province: stockProvince,
      lines: found.items.map((item) => ({
        line_item_id: item.id,
        gst_rate_class: item.product?.product_details?.gst_rate_class ?? null,
        price_paise: piecePricePaise(item),
      })),
    },
  })
}

updateTaxLinesWorkflow.hooks.setTaxLineContext(setGstTaxContext)
upsertTaxLinesWorkflow.hooks.setTaxLineContext(setGstTaxContext)
