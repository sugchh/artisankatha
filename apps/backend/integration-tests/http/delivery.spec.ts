import { Modules, ProductStatus } from "@medusajs/framework/utils"
import { createProductsWorkflow } from "@medusajs/medusa/core-flows"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { setupStore } from "../../src/scripts/setup-store"
import { setUpDeliveryWorkflow } from "../../src/workflows/set-up-delivery"

jest.setTimeout(60 * 1000)

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    /** The ways to deliver that the Store API offers a cart with one piece at this price. */
    async function deliveryFor(amount: number) {
      const container = getContainer()
      const { publishableKey } = await setupStore(container)
      const [channel] = await container.resolve(Modules.SALES_CHANNEL).listSalesChannels({})
      const { result: pieces } = await createProductsWorkflow(container).run({
        input: {
          products: [
            {
              title: "Kantha stole",
              status: ProductStatus.PUBLISHED,
              options: [{ title: "Default", values: ["Default"] }],
              variants: [
                {
                  title: "Default",
                  options: { Default: "Default" },
                  manage_inventory: false,
                  prices: [{ currency_code: "inr", amount }],
                },
              ],
              sales_channels: [{ id: channel.id }],
            },
          ],
        },
      })

      const key = { headers: { "x-publishable-api-key": publishableKey } }
      const { regions } = (await api.get("/store/regions", key)).data
      const items = [{ variant_id: pieces[0].variants[0].id, quantity: 1 }]
      const opened = await api.post("/store/carts", { region_id: regions[0].id, items }, key)
      const cart = opened.data.cart.id
      const { data } = await api.get(`/store/shipping-options?cart_id=${cart}`, key)
      return data.shipping_options
    }

    describe("delivery", () => {
      it("costs ₹99 below ₹1,500", async () => {
        const options = await deliveryFor(1499.99)

        expect(options).toMatchObject([{ name: "Standard delivery", amount: 99 }])
      })

      it("costs nothing from ₹1,500", async () => {
        const options = await deliveryFor(1500)

        expect(options).toMatchObject([{ name: "Standard delivery", amount: 0 }])
      })

      it("is set up once", async () => {
        await setupStore(getContainer())

        expect(await deliveryFor(640)).toHaveLength(1)
      })

      it("is set up whole or not at all", async () => {
        const container = getContainer()
        const [channel] = await container.resolve(Modules.SALES_CHANNEL).listSalesChannels({})
        const input = { sales_channel_id: channel.id, shipping_profile_id: "sp_none" }

        const run = setUpDeliveryWorkflow(container).run({ input })

        await expect(run).rejects.toMatchObject({ message: expect.stringContaining("sp_none") })
        const locations = container.resolve(Modules.STOCK_LOCATION)
        expect(await locations.listStockLocations({})).toHaveLength(0)
        const fulfillment = container.resolve(Modules.FULFILLMENT)
        expect(await fulfillment.listFulfillmentSets({})).toHaveLength(0)
      })
    })
  },
})
