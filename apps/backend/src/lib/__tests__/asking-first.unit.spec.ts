import { asValue, createContainer } from "@medusajs/framework/awilix"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { askingFirst } from "../asking-first"
import { untilItsEnd } from "../lease"

// The container of a workflow that can be given up (ADR 0167): what the completion of a bag writes with,
// and undoes with, does nothing more once its run is over.

class Orders {
  readonly calls: string[] = []
  readonly currency = "inr"
  async deleteOrders(id: string) {
    this.calls.push(id)
    return `deleted ${id}`
  }
}

/** The service of this name as a workflow gets it, and what it was asked to do. */
function given(name: string) {
  const service = new Orders()
  const names = [Modules.ORDER, Modules.CART, Modules.INVENTORY, Modules.PAYMENT, Modules.PROMOTION]
  const container = createContainer()
  for (const one of [...names, ContainerRegistrationKeys.LINK]) {
    container.register(one, asValue(one === name ? service : new Orders()))
  }
  const asking = askingFirst(container as MedusaContainer).resolve<Orders>(name)
  return { asking, calls: service.calls }
}

it.each([
  ...[Modules.ORDER, Modules.CART, Modules.INVENTORY, Modules.PAYMENT, Modules.PROMOTION],
  ContainerRegistrationKeys.LINK,
])("asks nothing of %s once the run was given up", async (name) => {
  const { asking, calls } = given(name)
  let late: Promise<unknown> = Promise.resolve()
  const run = untilItsEnd(
    async () => {
      expect(await asking.deleteOrders("in time")).toBe("deleted in time")
      late = new Promise((resolve) => setTimeout(resolve, 40)).then(() =>
        asking.deleteOrders("too late")
      )
      await late
    },
    { longestMs: 20 }
  )
  await expect(run).rejects.toThrow("given up")
  await expect(late).rejects.toThrow("given up")
  expect(calls).toEqual(["in time"])
})

it("is the service itself in everything else", () => {
  const { asking } = given(Modules.ORDER)
  expect(asking.constructor).toBe(Orders)
  expect(asking.currency).toBe("inr")
})
