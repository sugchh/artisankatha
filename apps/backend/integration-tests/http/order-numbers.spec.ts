import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import countOrdersFrom1001 from "../../src/migration-scripts/count-orders-from-1001"

jest.setTimeout(180_000)

// The one-time script that `medusa db:migrate` runs (ADR 0163), on the three databases it can meet:
// a new store's, one with a developer's low numbers, and one already past 1001. The seam is the
// script's default export, as Medusa calls it, and the number that Postgres gives the next order.

medusaIntegrationTestRunner({
  moduleName: "order-numbers",
  testSuite: ({ getContainer }) => {
    describe("the number an order gets", () => {
      let container: MedusaContainer

      beforeEach(() => {
        container = getContainer()
      })

      async function placeOrder(): Promise<number> {
        const order = await container
          .resolve(Modules.ORDER)
          .createOrders({ currency_code: "inr", email: "shopper@example.com" })
        return Number(order.display_id)
      }

      /** Leaves the counter as a store that has used every number up to `last` has it. */
      const countedTo = (last: number) =>
        container
          .resolve(ContainerRegistrationKeys.PG_CONNECTION)
          .raw("select setval('order_display_id_seq', ?)", [last])

      it("is 1001 for a new store's first order, and 1002 for the next", async () => {
        await countOrdersFrom1001({ container, args: [] })

        expect(await placeOrder()).toBe(1001)
        expect(await placeOrder()).toBe(1002)
      })

      it("is 1001 after a developer's low numbers, which their orders keep", async () => {
        await countedTo(38)
        expect(await placeOrder()).toBe(39)

        await countOrdersFrom1001({ container, args: [] })

        expect(await placeOrder()).toBe(1001)
        const orders = await container
          .resolve(Modules.ORDER)
          .listOrders({}, { select: ["display_id"] })
        expect(orders.map((order) => Number(order.display_id)).sort((a, b) => a - b)).toEqual([
          39, 1001,
        ])
      })

      it("goes on from where it stands in a store already past 1001", async () => {
        await countedTo(1500)

        await countOrdersFrom1001({ container, args: [] })

        expect(await placeOrder()).toBe(1501)
      })

      it("never goes back when the script runs again after an interrupted run", async () => {
        await countOrdersFrom1001({ container, args: [] })
        expect(await placeOrder()).toBe(1001)

        await countOrdersFrom1001({ container, args: [] })

        expect(await placeOrder()).toBe(1002)
      })
    })
  },
})
