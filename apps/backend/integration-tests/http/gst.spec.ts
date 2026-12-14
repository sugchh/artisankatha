import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { runSetupStore } from "../../src/scripts/setup-store"
import { checkoutAddress } from "../helpers/address"
import { signInOperator } from "../helpers/admin"
import { catalogFixture, createPiece, type CreatedPiece } from "../helpers/catalog"

jest.setTimeout(180_000)

// The old store's gst.spec.ts (ADR 0117). A shopper's cart gets its GST from the `gst` provider,
// driven through the Store routes the storefront's server calls: a cart with two pieces, an
// address and the delivery option setup-store made ("Standard delivery"). The warehouse
// setup-store makes outside production is in West Bengal (in-wb). The pieces sit on either side
// of the rates: a ₹999 Kantha saree of the apparel class (₹951.43 taxable at 5%, under the ₹2,500
// threshold, so 5%) and a ₹399 piece at a flat 18%. Together they are under the ₹1,500 of free
// delivery, so delivery is charged, and it follows the higher of the two rates. The address is the
// checkout's own shape (checkoutAddress), the only one the backend takes, and the cart has no
// email: an email gives it a customer, whose cart answers that customer's token alone (ADR 0098).
// The store's own last case: a Buy X Get Y promotion that includes taxes is taken, since Medusa
// 2.23 marks its discounts so (the owner's choice for old issue 626).

type TaxLine = { code: string; rate: number }

// Tax lines as the cart holds them, in a stable order, without ids.
function taxLines(lines: readonly TaxLine[] | undefined): TaxLine[] {
  return (lines ?? [])
    .map(({ code, rate }) => ({ code, rate }))
    .sort((a, b) => a.code.localeCompare(b.code))
}

medusaIntegrationTestRunner({
  moduleName: "gst",
  testSuite: ({ api, getContainer }) => {
    describe("GST on a shopper's cart", () => {
      let headers: { headers: Record<string, string> }
      let admin: { headers: Record<string, string>; validateStatus: () => boolean }
      let regionId: string
      let saree: CreatedPiece
      let hanging: CreatedPiece

      beforeAll(async () => {
        const container = getContainer()
        const { publishableKey } = await runSetupStore(container, { appEnv: "test", check: false })
        headers = { headers: { "x-publishable-api-key": String(publishableKey) } }
        admin = { headers: await signInOperator(container, api), validateStatus: () => true }
        const { data: regions } = await container
          .resolve(ContainerRegistrationKeys.QUERY)
          .graph({ entity: "region", fields: ["id"] })
        regionId = regions[0]!.id

        const fixture = await catalogFixture(container)
        saree = await createPiece(container, fixture, {
          handle: "kantha-saree-madder",
          title: "Kantha saree, madder",
          sku: "KANTHA-SAR-001",
          price: 999,
          details: { gst_rate_class: "apparel_threshold" },
        })
        hanging = await createPiece(container, fixture, {
          handle: "kantha-wall-hanging",
          title: "Kantha wall hanging",
          sku: "KANTHA-SAR-002",
          price: 399,
          details: { gst_rate_class: "flat_18" },
        })
      })

      // A cart with both pieces delivered to a state, on "Standard delivery".
      async function cartDeliveredTo(province: string) {
        const created = await api.post("/store/carts", { region_id: regionId }, headers)
        const cartId: string = created.data.cart.id
        for (const piece of [saree, hanging]) {
          await api.post(
            `/store/carts/${cartId}/line-items`,
            { variant_id: piece.variant_id, quantity: 1 },
            headers
          )
        }
        await api.post(
          `/store/carts/${cartId}`,
          { shipping_address: checkoutAddress({ province }) },
          headers
        )

        const { data: listing } = await api.get(
          `/store/shipping-options?cart_id=${cartId}`,
          headers
        )
        const options: { id: string; name: string }[] = listing.shipping_options
        expect(options.map((option) => option.name)).toEqual(["Standard delivery"])

        const { data } = await api.post(
          `/store/carts/${cartId}/shipping-methods`,
          { option_id: options[0]!.id },
          headers
        )
        return data.cart
      }

      function linesOf(cart: {
        items: { variant_id: string; tax_lines?: TaxLine[] }[]
        shipping_methods: { amount: number; tax_lines?: TaxLine[] }[]
      }) {
        const byVariant = (piece: CreatedPiece) =>
          taxLines(cart.items.find((item) => item.variant_id === piece.variant_id)?.tax_lines)
        return {
          saree: byVariant(saree),
          hanging: byVariant(hanging),
          shipping: cart.shipping_methods.map((method) => ({
            amount: method.amount,
            tax_lines: taxLines(method.tax_lines),
          })),
        }
      }

      it("splits each line into CGST and SGST at half its rate when the place of supply is the warehouse's state", async () => {
        const cart = await cartDeliveredTo("in-wb")

        expect(linesOf(cart)).toEqual({
          saree: [
            { code: "CGST", rate: 2.5 },
            { code: "SGST", rate: 2.5 },
          ],
          hanging: [
            { code: "CGST", rate: 9 },
            { code: "SGST", rate: 9 },
          ],
          // ₹99 below the free-delivery threshold, at the wall hanging's 18%.
          shipping: [
            {
              amount: 99,
              tax_lines: [
                { code: "CGST", rate: 9 },
                { code: "SGST", rate: 9 },
              ],
            },
          ],
        })
      })

      it("charges one IGST line at the full rate when the place of supply is another state", async () => {
        const cart = await cartDeliveredTo("in-mh")

        expect(linesOf(cart)).toEqual({
          saree: [{ code: "IGST", rate: 5 }],
          hanging: [{ code: "IGST", rate: 18 }],
          shipping: [{ amount: 99, tax_lines: [{ code: "IGST", rate: 18 }] }],
        })
      })

      it("moves the whole cart to the new supply type when the shopper changes the delivery state", async () => {
        const inBengal = await cartDeliveredTo("in-wb")

        const { data } = await api.post(
          `/store/carts/${inBengal.id}`,
          {
            shipping_address: checkoutAddress({
              city: "Pune",
              province: "in-mh",
              postal_code: "411001",
            }),
          },
          headers
        )

        expect(linesOf(data.cart)).toEqual({
          saree: [{ code: "IGST", rate: 5 }],
          hanging: [{ code: "IGST", rate: 18 }],
          shipping: [{ amount: 99, tax_lines: [{ code: "IGST", rate: 18 }] }],
        })
      })

      // The store's own case: GST sits inside the prices, so the shopper pays what the pieces and
      // the delivery say, ₹999, ₹399 and ₹99, and the tax is the part of that total Medusa names.
      it("keeps the total the shopper sees, and names the GST inside it", async () => {
        const cart = await cartDeliveredTo("in-wb")

        expect(cart.total).toBe(1497)
        // ₹999 at 5%, ₹399 at 18% and ₹99 at 18%: ₹47.571, ₹60.864 and ₹15.102, which Medusa adds
        // unrounded, so ₹123.54 to the paisa.
        expect(cart.tax_total).toBeCloseTo(123.54, 2)
      })

      // The operator creates promotions in Admin, automatic and rule-based (ADR-63), through
      // Medusa's own promotion routes. A discount on a piece must include taxes, as the store's
      // prices do: the GST context reads each line's price after its discount and refuses a
      // tax-exclusive one, which would fail every cart the promotion matches. So Admin refuses
      // such a promotion when it is saved, and nothing of it is kept.
      describe("a promotion on the cart", () => {
        // 12.5% off every piece, as Admin's "Percentage off product" sends it: Admin offers no
        // "Does promotion include taxes?" switch there.
        const MONSOON = {
          code: "MONSOON",
          type: "standard",
          status: "active",
          is_automatic: true,
          is_tax_inclusive: false,
          application_method: {
            type: "percentage",
            target_type: "items",
            allocation: "across",
            value: 12.5,
          },
        }

        it("refuses a promotion on the pieces that does not include taxes, and keeps none", async () => {
          const refused = await api.post("/admin/promotions", MONSOON, admin)

          expect(refused.status).toBe(400)
          expect(refused.data.message).toMatch(/MONSOON does not include taxes/)
          const { data } = await api.get("/admin/promotions", admin)
          expect(data.promotions).toEqual([])
        })

        it("refuses a change that stops a promotion including taxes, and keeps it as it was", async () => {
          const created = await api.post(
            "/admin/promotions",
            { ...MONSOON, is_tax_inclusive: true },
            admin
          )
          expect(created.status).toBe(200)
          const id: string = created.data.promotion.id

          const refused = await api.post(
            `/admin/promotions/${id}`,
            { is_tax_inclusive: false },
            admin
          )

          expect(refused.status).toBe(400)
          expect(refused.data.message).toMatch(/MONSOON does not include taxes/)
          const { data } = await api.get(`/admin/promotions/${id}`, admin)
          expect(data.promotion.is_tax_inclusive).toBe(true)
        })

        it("carries a promotion that includes taxes through the cart to its delivery", async () => {
          const created = await api.post(
            "/admin/promotions",
            { ...MONSOON, is_tax_inclusive: true },
            admin
          )
          expect(created.status).toBe(200)

          const cart = await cartDeliveredTo("in-wb")

          expect(cart.promotions.map((promotion: { code: string }) => promotion.code)).toEqual([
            "MONSOON",
          ])
          // ₹874.13 and ₹349.13 a piece after the discount: the same rates.
          expect(linesOf(cart)).toEqual({
            saree: [
              { code: "CGST", rate: 2.5 },
              { code: "SGST", rate: 2.5 },
            ],
            hanging: [
              { code: "CGST", rate: 9 },
              { code: "SGST", rate: 9 },
            ],
            shipping: [
              {
                amount: 99,
                tax_lines: [
                  { code: "CGST", rate: 9 },
                  { code: "SGST", rate: 9 },
                ],
              },
            ],
          })
        })

        it("takes free delivery, whose discount falls on the shipping method, as Admin sends it", async () => {
          const created = await api.post(
            "/admin/promotions",
            {
              code: "FREEDELIVERY",
              type: "standard",
              status: "active",
              is_automatic: true,
              is_tax_inclusive: false,
              application_method: {
                type: "percentage",
                target_type: "shipping_methods",
                allocation: "across",
                value: 100,
              },
            },
            admin
          )
          expect(created.status).toBe(200)

          const cart = await cartDeliveredTo("in-wb")

          expect(cart.shipping_discount_total).toBe(99)
        })

        // The store's own case (ADR 0117): buy the saree, get the wall hanging free. Admin's form
        // saves every Buy X Get Y as not including taxes, which the rule refuses as any other; one
        // that includes taxes, saved through the API, reaches the cart with its discount marked
        // so, and the free hanging keeps its 18%, on nothing.
        it("takes a Buy X Get Y promotion that includes taxes, and taxes the cart at its rates", async () => {
          const created = await api.post(
            "/admin/promotions",
            {
              code: "SAREEGIFT",
              type: "buyget",
              status: "active",
              is_automatic: true,
              is_tax_inclusive: true,
              rules: [],
              application_method: {
                type: "percentage",
                target_type: "items",
                allocation: "each",
                value: 100,
                max_quantity: 1,
                apply_to_quantity: 1,
                buy_rules_min_quantity: 1,
                buy_rules: [
                  { attribute: "items.product.id", operator: "eq", values: [saree.product_id] },
                ],
                target_rules: [
                  { attribute: "items.product.id", operator: "eq", values: [hanging.product_id] },
                ],
              },
            },
            admin
          )
          expect(created.status).toBe(200)

          const cart = await cartDeliveredTo("in-wb")

          const line = (piece: CreatedPiece) =>
            cart.items.find((item: { variant_id: string }) => item.variant_id === piece.variant_id)
          // The whole ₹399 off, marked as including taxes, so the GST context reads ₹0 a piece.
          expect(line(hanging).adjustments).toEqual([
            expect.objectContaining({ code: "SAREEGIFT", amount: 399, is_tax_inclusive: true }),
          ])
          expect(linesOf(cart)).toEqual({
            saree: [
              { code: "CGST", rate: 2.5 },
              { code: "SGST", rate: 2.5 },
            ],
            hanging: [
              { code: "CGST", rate: 9 },
              { code: "SGST", rate: 9 },
            ],
            shipping: [
              {
                amount: 99,
                tax_lines: [
                  { code: "CGST", rate: 9 },
                  { code: "SGST", rate: 9 },
                ],
              },
            ],
          })
        })
      })
    })
  },
})
