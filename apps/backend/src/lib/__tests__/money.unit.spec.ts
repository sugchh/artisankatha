import { toPaise } from "@artisankatha/shared"
import { MathBN, decorateCartTotals } from "@medusajs/framework/utils"

import { paiseOf } from "../money"

// The store's own (ADR 0173): an amount of Medusa's in paise. Medusa works a price that includes GST
// out through the tax, with 20 decimals, so half a paisa comes back as 1148.12499999999999999. The
// Store API sends the shopper's page the number nearest to it, 1148.125. The backend has to round
// what the page rounds: a paisa between them is a total that "changed" at every press of Pay.

/** One line's cart in Medusa's own sums: its price in rupees, its GST and the parts taken off it in turn. */
function cartOf(price: number, gst: number, percentages: readonly number[]) {
  let left = MathBN.convert(price)
  const adjustments = percentages.map((percentage) => {
    const amount = MathBN.div(MathBN.mult(left, percentage), 100)
    left = MathBN.sub(left, amount)
    return { amount, is_tax_inclusive: true }
  })
  const rate = { code: "CGST", rate: gst / 2 }
  return decorateCartTotals({
    items: [
      {
        id: "item_1",
        unit_price: price,
        quantity: 1,
        is_tax_inclusive: true,
        tax_lines: [rate, { ...rate, code: "SGST" }],
        adjustments,
      },
    ],
    shipping_methods: [],
  } as never) as unknown as { total: never }
}

/** The total as the Store API sends it. */
const sent = (cart: Readonly<{ total: unknown }>) =>
  (JSON.parse(JSON.stringify(cart)) as { total: number }).total

describe("an amount of Medusa's in paise", () => {
  it("rounds half a paisa up, whatever Medusa's own division left of it", () => {
    // 12.5% off ₹1,199 is ₹1,049.125.
    const { total } = cartOf(1199, 3, [12.5])

    expect(MathBN.convert(total).toFixed()).toMatch(/^1049\.1249{9,}/)
    expect(paiseOf(total)).toBe(104_913)
  })

  it("is what the shopper's page makes of the same total, for every price and percentage", () => {
    const apart: string[] = []
    for (const percentages of [[2.5], [12.5], [17.5], [33.33], [10, 5], [15, 15], [12.5, 7]]) {
      for (const gst of [3, 5, 18]) {
        for (let price = 101; price < 5_000; price += 38) {
          const cart = cartOf(price, gst, percentages)
          // Worked out in whole numbers: ten-thousandths of a percent of a paisa.
          const left = percentages.reduce(
            (part, percentage) => part * BigInt(10_000 - Math.round(percentage * 100)),
            BigInt(price * 100)
          )
          const scale = 10_000n ** BigInt(percentages.length)
          const worked = Number((2n * left + scale) / (2n * scale))
          if (paiseOf(cart.total) !== worked || toPaise(sent(cart)) !== worked) {
            apart.push(`${percentages.join("% then ")}% off ₹${price} at ${gst}%`)
          }
        }
      }
    }
    expect(apart).toEqual([])
  })
})
