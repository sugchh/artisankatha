import type { GstRateClass } from "@artisankatha/shared"
import type { BigNumberInput, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { StepResponse } from "@medusajs/framework/workflows-sdk"
import {
  updateOrderTaxLinesWorkflow,
  updateTaxLinesWorkflow,
  upsertTaxLinesWorkflow,
} from "@medusajs/medusa/core-flows"

import { addedPricePaise, factsOfPieces, rateClassOf } from "../../lib/added-piece"
import { warehouseProvince } from "../../lib/warehouse"
import {
  GST_CONTEXT_KEY,
  piecePricePaise,
  type CartLine,
  type GstTaxContext,
} from "../../modules/gst/context"

// The facts the `gst` provider needs (ADR 0117). For a cart they are added to Medusa's tax calculation
// through the setTaxLineContext hook of both cart tax workflows: updateTaxLinesWorkflow taxes the
// whole cart again (a new delivery state), upsertTaxLinesWorkflow the lines a change touched. The
// provider can't query other modules, so this reads the warehouse's state and, for every line of
// the cart, the piece's rate class and one piece's price after the line's discount: delivery
// follows the highest rate among them, even when only the delivery changed. Without a delivery
// state nothing is charged, so a bag with no address yet costs one read here. For a piece that joins an
// order (ADR 0208) they come through the same hook of updateOrderTaxLinesWorkflow.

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

  return new StepResponse({
    [GST_CONTEXT_KEY]: {
      stock_province: await warehouseProvince(query),
      lines: found.items.map((item) => ({
        line_item_id: item.id,
        gst_rate_class: item.product?.product_details?.gst_rate_class ?? null,
        price_paise: piecePricePaise(item),
      })),
    },
  })
}

/** What the order hook is handed: the order as Medusa read it, and its lines that are to be taxed. */
type TaxedOrder = Readonly<{
  order: Readonly<{ id: string; shipping_address?: Readonly<{ province?: string | null }> | null }>
  /** A line here has no number of pieces and no discount: a piece that joins an order gets none. */
  items?: readonly Readonly<{ id: string; product_id: string | null; unit_price: BigNumberInput }>[]
}>

/**
 * The same for the pieces that join an order. Medusa taxes them once, at today's rates and before it writes
 * the edit's own price, so the store looks at them again after it (`settleAddedPieces`). A piece that no
 * rate can be told for is refused here in the operator's words, before the provider meets it.
 */
async function setOrderGstTaxContext(
  { order, items }: TaxedOrder,
  { container }: Readonly<{ container: MedusaContainer }>
): Promise<StepResponse<{ [GST_CONTEXT_KEY]: GstTaxContext } | undefined>> {
  if (!order.shipping_address?.province || !items?.length) return new StepResponse(undefined)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const [stock_province, factsOf] = await Promise.all([
    warehouseProvince(query),
    factsOfPieces(
      query,
      items.map(({ product_id }) => product_id)
    ),
  ])
  return new StepResponse({
    [GST_CONTEXT_KEY]: {
      stock_province,
      lines: items.map((item) => ({
        line_item_id: item.id,
        gst_rate_class: rateClassOf(factsOf(item.product_id)),
        price_paise: addedPricePaise(item.unit_price),
      })),
    },
  })
}

updateTaxLinesWorkflow.hooks.setTaxLineContext(setGstTaxContext)
upsertTaxLinesWorkflow.hooks.setTaxLineContext(setGstTaxContext)
updateOrderTaxLinesWorkflow.hooks.setTaxLineContext(setOrderGstTaxContext)
