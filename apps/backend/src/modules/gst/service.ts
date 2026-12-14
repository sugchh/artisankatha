import {
  findIndianState,
  gstRateBp,
  gstTaxLines,
  percentFromRateBp,
  shippingGstRateBp,
  supplyTypeOf,
  type GstTaxLine,
  type RateBp,
} from "@artisankatha/shared"
import type {
  ITaxProvider,
  ItemTaxCalculationLine,
  ItemTaxLineDTO,
  ShippingTaxCalculationLine,
  ShippingTaxLineDTO,
  TaxCalculationContext,
} from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"

import { GST_CONTEXT_KEY, GstTaxContext } from "./context"

// The `gst` tax provider (ADR 0117): each cart line's rate from its piece's rate class through the
// dated table in packages/shared/src/gst.ts, as CGST and SGST at half the rate each when the
// delivery state is the warehouse's state, else as one IGST line, and the delivery at the highest
// rate among the cart's pieces. Medusa's own tax rates for the region play no part.

type Clock = () => Date

type MedusaTaxLine = Pick<ItemTaxLineDTO, "code" | "name" | "rate" | "provider_id">

export default class GstTaxProvider implements ITaxProvider {
  static identifier = "gst"

  private readonly clock: Clock

  // Medusa passes the tax module's container and this provider's options, and it needs neither. A
  // test passes a fixed clock, so a later row of the table can't move its rates.
  constructor(_container: unknown, _options: unknown, clock: Clock = () => new Date()) {
    this.clock = clock
  }

  getIdentifier(): string {
    return GstTaxProvider.identifier
  }

  async getTaxLines(
    itemLines: ItemTaxCalculationLine[],
    shippingLines: ShippingTaxCalculationLine[],
    context: TaxCalculationContext
  ): Promise<(ItemTaxLineDTO | ShippingTaxLineDTO)[]> {
    // No state, no place of supply: nothing is charged until the address names one, which the
    // checkout asks for.
    const province = context.address.province_code
    if (!province) return []
    // The shopper's address, not the store's: an answer they can fix.
    if (!findIndianState(province)) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "The delivery state is not a state of India"
      )
    }

    const gst = readContext(context)
    const supply = supplyTypeOf(province, gst.stock_province)
    const at = this.clock()
    const rates = new Map(gst.lines.map((line) => [line.line_item_id, rateOf(line, at)]))

    const items = itemLines.flatMap(({ line_item }) => {
      const rate = rates.get(line_item.id)
      if (rate === undefined) {
        throw new MedusaError(
          MedusaError.Types.UNEXPECTED_STATE,
          `The GST context has no line ${line_item.id}`
        )
      }
      return gstTaxLines(rate, supply).map((line) => ({
        line_item_id: line_item.id,
        ...this.toMedusa(line),
      }))
    })
    const shippingRate = shippingGstRateBp([...rates.values()])
    const shipping = shippingLines.flatMap(({ shipping_line }) =>
      gstTaxLines(shippingRate, supply).map((line) => ({
        shipping_line_id: shipping_line.id,
        ...this.toMedusa(line),
      }))
    )
    return [...items, ...shipping]
  }

  private toMedusa(line: GstTaxLine): MedusaTaxLine {
    return {
      code: line.code,
      name: line.code,
      rate: percentFromRateBp(line.rate_bp),
      provider_id: this.getIdentifier(),
    }
  }
}

// The hook adds the context to every cart's tax calculation. Without it, a path went around the
// hook, and any rate would be a guess.
function readContext(context: TaxCalculationContext): GstTaxContext {
  const parsed = GstTaxContext.safeParse(context.additional_context?.[GST_CONTEXT_KEY])
  if (!parsed.success) {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      "The GST context is missing or malformed, so no rate can be charged"
    )
  }
  return parsed.data
}

function rateOf(line: GstTaxContext["lines"][number], at: Date): RateBp {
  if (!line.gst_rate_class) {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      `The piece in line ${line.line_item_id} has no GST rate class`
    )
  }
  return gstRateBp(line.gst_rate_class, line.price_paise, at)
}
