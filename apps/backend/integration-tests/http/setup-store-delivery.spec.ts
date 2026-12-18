import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import {
  createLinksWorkflow,
  createOrderFulfillmentWorkflow,
  dismissLinksWorkflow,
} from "@medusajs/medusa/core-flows"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { runSetupStore } from "../../src/scripts/setup-store"
import { catalogFixture, createPiece } from "../helpers/catalog"
import { orderPlacer } from "../helpers/orders"
import { standInShiprocket } from "../helpers/shiprocket"
import { accountHolder } from "../helpers/shopper"
import { snapshot } from "../helpers/snapshot"

jest.setTimeout(180_000)

// setup-store's delivery on Shiprocket (ADR 0141), for a store set up before this store had
// Shiprocket. setup-store.spec.ts holds the rest of the script's cases.

// An order asks Shiprocket about its PIN code, and `--check` reads the pickup locations: the
// stand-in answers the PIN codes, and the rest goes on to the fake Shiprocket.
standInShiprocket()

medusaIntegrationTestRunner({
  moduleName: "setup-store-delivery",
  testSuite: ({ api, getContainer }) => {
    describe("setup-store's delivery", () => {
      let container: MedusaContainer

      beforeEach(() => {
        container = getContainer()
      })

      // The store's own case (ADR 0141): a store set up before Shiprocket has Standard delivery on
      // Medusa's manual provider, its warehouse linked to that provider, and orders whose shipping
      // method names the option. Medusa keeps the row of a provider it no longer loads, turned off,
      // as the learner's store has manual_manual once this backend starts. One run moves the option
      // onto Shiprocket in place, so those orders are shipped through Shiprocket too.
      it("moves Standard delivery of a store set up before Shiprocket onto it in place, which --check names first, so its orders ship through Shiprocket", async () => {
        const { publishableKey } = await runSetupStore(container, { appEnv: "test", check: false })
        const headers = { "x-publishable-api-key": String(publishableKey) }
        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        const { data: regions } = await query.graph({ entity: "region", fields: ["id"] })
        const placer = orderPlacer({ api, headers, regionId: regions[0]!.id })
        const owner = await accountHolder(api, headers)
        const fixture = await catalogFixture(container)
        const piece = await createPiece(container, fixture, {
          handle: "kantha-stole",
          title: "Kantha stole",
          sku: "KANTHA-STL-001",
          price: 800,
          stocked: 3,
        })
        const orderId = await placer.placedCod([{ piece }], "700029", owner)

        // The store as lesson 125's setup-store left it.
        const warehouse = { stock_location_id: fixture.warehouse_id }
        const { data: options } = await query.graph({ entity: "shipping_option", fields: ["id"] })
        const optionId = options[0]!.id
        await container
          .resolve(ContainerRegistrationKeys.PG_CONNECTION)
          .raw(
            `insert into fulfillment_provider (id, is_enabled) values ('manual_manual', false) on conflict (id) do nothing`
          )
        await createLinksWorkflow(container).run({
          input: [
            {
              [Modules.STOCK_LOCATION]: warehouse,
              [Modules.FULFILLMENT]: { fulfillment_provider_id: "manual_manual" },
            },
          ],
        })
        await container
          .resolve(Modules.FULFILLMENT)
          .updateShippingOptions(optionId, { provider_id: "manual_manual", data: null })
        await dismissLinksWorkflow(container).run({
          input: [
            {
              [Modules.STOCK_LOCATION]: warehouse,
              [Modules.FULFILLMENT]: { fulfillment_provider_id: "shiprocket_shiprocket" },
            },
          ],
        })
        // Each shipping option, with its prices' amounts from the least.
        const option = async () => {
          const { data } = await query.graph({
            entity: "shipping_option",
            fields: ["id", "name", "provider_id", "data", "price_type", "prices.amount"],
          })
          // The prices come through a link, which Medusa's written types leave out.
          type Row = Record<string, unknown> & { prices?: ({ amount: unknown } | null)[] | null }
          return (data as Row[]).map(({ prices, ...rest }) => ({
            ...rest,
            amounts: (prices ?? []).map((price) => Number(price?.amount)).sort((a, b) => a - b),
          }))
        }
        const earlier = await option()
        expect(earlier).toEqual([
          {
            id: optionId,
            name: "Standard delivery",
            provider_id: "manual_manual",
            data: null,
            price_type: "flat",
            amounts: [0, 99],
          },
        ])

        const before = await snapshot(container)
        const check = await runSetupStore(container, { appEnv: "test", check: true })
        expect(check.missing).toEqual([
          {
            kind: "fulfillment_provider",
            description: expect.stringMatching(/linked to shiprocket_shiprocket/),
          },
          {
            kind: "shipping_option",
            description: expect.stringMatching(
              new RegExp(
                `Standard delivery \\(${optionId}\\) moved from manual_manual to shiprocket_shiprocket, keeping its id`
              )
            ),
          },
        ])
        expect(await snapshot(container)).toEqual(before)

        const moved = await runSetupStore(container, { appEnv: "test", check: false })
        expect(moved.missing.map((item) => item.kind)).toEqual([
          "fulfillment_provider",
          "shipping_option",
        ])
        // The same option, its name and its prices as they were, on Shiprocket's `standard`.
        expect(await option()).toEqual([
          {
            ...earlier[0],
            provider_id: "shiprocket_shiprocket",
            data: { id: "standard" },
          },
        ])

        // The order's shipping method still names the option, so its fulfilment is Shiprocket's:
        // refused until Create shipment has booked the courier, and made from the booked shipment.
        const { data: orders } = await query.graph({
          entity: "order",
          fields: ["items.id", "items.quantity", "shipping_methods.shipping_option_id"],
          filters: { id: orderId },
        })
        const [order] = orders
        expect(order!.shipping_methods).toEqual([
          expect.objectContaining({ shipping_option_id: optionId }),
        ])
        const lines = order!.items as unknown as { id: string; quantity: number }[]
        const items = lines.map((item) => ({ id: item.id, quantity: item.quantity }))
        await expect(
          createOrderFulfillmentWorkflow(container).run({ input: { order_id: orderId, items } })
        ).rejects.toMatchObject({ message: expect.stringMatching(/Create shipment/) })
        const booked = {
          sr_order_ref: "AK-1001",
          sr_order_id: "16161616",
          sr_shipment_id: "15151515",
          awb: "321055706540",
          tracking_url: "https://shiprocket.co/tracking/321055706540",
          label_url: "https://labels.example/15151515.pdf",
        }
        const { result: fulfillment } = await createOrderFulfillmentWorkflow(container).run({
          input: { order_id: orderId, items, additional_data: { shipment: booked } },
        })
        expect(fulfillment).toMatchObject({ provider_id: "shiprocket_shiprocket" })

        const ready = await runSetupStore(container, { appEnv: "test", check: true })
        expect(ready.missing).toEqual([])
      })
    })
  },
})
