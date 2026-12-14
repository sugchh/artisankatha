import type {
  ItemTaxCalculationLine,
  ShippingTaxCalculationLine,
  TaxCalculationContext,
} from "@medusajs/framework/types"

import { toPaise } from "@artisankatha/shared"

import type { GstTaxContext } from "../context"
import GstTaxProvider from "../service"

// The provider at its Medusa seam (04 D.2, 03 §3.8.5): the lines Medusa asks
// about and the tax context in, GST lines out. Medusa 2.21.1 asks twice per
// cart, once for the items and once for the shipping methods, so the context
// the setTaxLineContext hook adds carries every line of the cart, and the
// shipping call still sees the rates it follows. Rates are the table's 3%,
// 5% and 18%; the clock is fixed so a future row of the dated table cannot
// move these expectations.
const ON_SALE = new Date("2026-10-01T06:30:00Z")
const provider = new GstTaxProvider({}, {}, () => ON_SALE)

const FROM_BENGAL: GstTaxContext = {
  stock_province: "in-wb",
  lines: [
    // A ₹1,499 stole at a flat 5%.
    { line_item_id: "item_stole", gst_rate_class: "flat_5", price_paise: toPaise(1499) },
    // A ₹2,999 saree: ₹2,856.19 taxable at 5%, past the ₹2,500 threshold, so 18%.
    { line_item_id: "item_saree", gst_rate_class: "apparel_threshold", price_paise: toPaise(2999) },
  ],
}

// A ₹1,299 imitation-jewellery set at a flat 3%.
const JEWELLERY_SET: GstTaxContext["lines"][number] = {
  line_item_id: "item_set",
  gst_rate_class: "flat_3",
  price_paise: toPaise(1299),
}

function item(id: string, unitPrice: number): ItemTaxCalculationLine {
  return {
    line_item: {
      id,
      product_id: `prod_${id}`,
      quantity: 1,
      unit_price: unitPrice,
      currency_code: "inr",
    },
    rates: [],
  }
}

const shipping: ShippingTaxCalculationLine = {
  shipping_line: {
    id: "sm_standard",
    shipping_option_id: "so_standard",
    unit_price: 99,
    currency_code: "inr",
  },
  rates: [],
}

function deliveredTo(
  province: string | null,
  gst: GstTaxContext | null = FROM_BENGAL
): TaxCalculationContext {
  return {
    address: { country_code: "in", province_code: province },
    ...(gst ? { additional_context: { gst } } : {}),
  }
}

describe("GstTaxProvider", () => {
  it("is the gst provider", () => {
    expect(GstTaxProvider.identifier).toBe("gst")
    expect(provider.getIdentifier()).toBe("gst")
  })

  it("splits each line into CGST and SGST at half its rate when the place of supply is the warehouse's state", async () => {
    const lines = await provider.getTaxLines(
      [item("item_stole", 1499), item("item_saree", 2999)],
      [],
      deliveredTo("in-wb")
    )

    expect(lines).toEqual([
      { line_item_id: "item_stole", code: "CGST", name: "CGST", rate: 2.5, provider_id: "gst" },
      { line_item_id: "item_stole", code: "SGST", name: "SGST", rate: 2.5, provider_id: "gst" },
      { line_item_id: "item_saree", code: "CGST", name: "CGST", rate: 9, provider_id: "gst" },
      { line_item_id: "item_saree", code: "SGST", name: "SGST", rate: 9, provider_id: "gst" },
    ])
  })

  it("charges one IGST line at the full rate when the place of supply is another state", async () => {
    const lines = await provider.getTaxLines(
      [item("item_stole", 1499), item("item_saree", 2999)],
      [],
      deliveredTo("in-mh")
    )

    expect(lines).toEqual([
      { line_item_id: "item_stole", code: "IGST", name: "IGST", rate: 5, provider_id: "gst" },
      { line_item_id: "item_saree", code: "IGST", name: "IGST", rate: 18, provider_id: "gst" },
    ])
  })

  it("taxes shipping at the highest rate among the cart's lines, even when asked about shipping alone", async () => {
    expect(await provider.getTaxLines([], [shipping], deliveredTo("in-wb"))).toEqual([
      { shipping_line_id: "sm_standard", code: "CGST", name: "CGST", rate: 9, provider_id: "gst" },
      { shipping_line_id: "sm_standard", code: "SGST", name: "SGST", rate: 9, provider_id: "gst" },
    ])
    expect(await provider.getTaxLines([], [shipping], deliveredTo("Maharashtra"))).toEqual([
      { shipping_line_id: "sm_standard", code: "IGST", name: "IGST", rate: 18, provider_id: "gst" },
    ])
  })

  it("taxes a ₹1,299 imitation-jewellery set at 1.5% CGST and 1.5% SGST, or 3% IGST, and delivery with it", async () => {
    const jewellery: GstTaxContext = { stock_province: "in-wb", lines: [JEWELLERY_SET] }

    expect(
      await provider.getTaxLines(
        [item("item_set", 1299)],
        [shipping],
        deliveredTo("in-wb", jewellery)
      )
    ).toEqual([
      { line_item_id: "item_set", code: "CGST", name: "CGST", rate: 1.5, provider_id: "gst" },
      { line_item_id: "item_set", code: "SGST", name: "SGST", rate: 1.5, provider_id: "gst" },
      {
        shipping_line_id: "sm_standard",
        code: "CGST",
        name: "CGST",
        rate: 1.5,
        provider_id: "gst",
      },
      {
        shipping_line_id: "sm_standard",
        code: "SGST",
        name: "SGST",
        rate: 1.5,
        provider_id: "gst",
      },
    ])
    expect(
      await provider.getTaxLines(
        [item("item_set", 1299)],
        [shipping],
        deliveredTo("in-mh", jewellery)
      )
    ).toEqual([
      { line_item_id: "item_set", code: "IGST", name: "IGST", rate: 3, provider_id: "gst" },
      { shipping_line_id: "sm_standard", code: "IGST", name: "IGST", rate: 3, provider_id: "gst" },
    ])
  })

  it("taxes delivery at 5%, not 3%, when a jewellery set travels with a flat 5% stole", async () => {
    const mixed: GstTaxContext = {
      stock_province: "in-wb",
      lines: [
        JEWELLERY_SET,
        { line_item_id: "item_stole", gst_rate_class: "flat_5", price_paise: toPaise(1499) },
      ],
    }

    expect(await provider.getTaxLines([], [shipping], deliveredTo("in-mh", mixed))).toEqual([
      { shipping_line_id: "sm_standard", code: "IGST", name: "IGST", rate: 5, provider_id: "gst" },
    ])
  })

  it("judges the apparel threshold on the per-piece price after discount that the context carries", async () => {
    // ₹2,999 with ₹449 off a piece is ₹2,550: ₹2,428.57 taxable at 5%, so 5%.
    const discounted: GstTaxContext = {
      stock_province: "in-wb",
      lines: [
        {
          line_item_id: "item_saree",
          gst_rate_class: "apparel_threshold",
          price_paise: toPaise(2550),
        },
      ],
    }

    expect(
      await provider.getTaxLines([item("item_saree", 2999)], [], deliveredTo("in-od", discounted))
    ).toEqual([
      { line_item_id: "item_saree", code: "IGST", name: "IGST", rate: 5, provider_id: "gst" },
    ])
  })

  it("charges nothing while the delivery address has no state, since the place of supply is unknown", async () => {
    expect(
      await provider.getTaxLines([item("item_stole", 1499)], [shipping], deliveredTo(null))
    ).toEqual([])
  })

  it("refuses a delivery state that is not a state of India as the shopper's error", async () => {
    await expect(
      provider.getTaxLines([item("item_stole", 1499)], [], deliveredTo("Atlantis"))
    ).rejects.toMatchObject({ type: "invalid_data", message: expect.stringMatching(/state/) })
  })

  it("refuses to tax without the cart's GST context rather than guess a rate", async () => {
    await expect(
      provider.getTaxLines([item("item_stole", 1499)], [], deliveredTo("in-wb", null))
    ).rejects.toThrow(/GST context/)
  })

  it("refuses a line the context does not know, and a piece with no rate class", async () => {
    await expect(
      provider.getTaxLines([item("item_unknown", 1499)], [], deliveredTo("in-wb"))
    ).rejects.toThrow(/item_unknown/)

    const unclassed: GstTaxContext = {
      stock_province: "in-wb",
      lines: [{ line_item_id: "item_stole", gst_rate_class: null, price_paise: toPaise(1499) }],
    }
    await expect(
      provider.getTaxLines([item("item_stole", 1499)], [], deliveredTo("in-wb", unclassed))
    ).rejects.toThrow(/rate class/)
  })
})
