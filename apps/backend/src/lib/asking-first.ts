import { asValue } from "@medusajs/framework/awilix"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { assertHeld } from "./lease"

// What Medusa's completion writes with, and undoes with when it fails.
const WRITERS = [
  ...[Modules.ORDER, Modules.CART, Modules.INVENTORY, Modules.PAYMENT, Modules.PROMOTION],
  ContainerRegistrationKeys.LINK,
]

/**
 * A container for a workflow of Medusa's that can be given up (lib/lease.ts): whatever it writes with asks
 * first whether its run still has the lock. Nothing stops the code of a run that was given up. It goes on
 * once its answer comes after all, or undoes what it did, and by then another run may have taken that over.
 */
export function askingFirst(container: MedusaContainer): MedusaContainer {
  const scope = container.createScope()
  for (const name of WRITERS) {
    const service = container.resolve<object>(name)
    const asking = new Proxy(service, {
      get(target, key) {
        const value: unknown = Reflect.get(target, key)
        // Medusa knows a module by its class, and only then ties what its calls emit to the workflow.
        if (typeof value !== "function" || key === "constructor") return value
        return (...args: unknown[]): unknown => {
          assertHeld()
          return value.apply(target, args)
        }
      },
    })
    scope.register(name, asValue(asking))
  }
  return scope as MedusaContainer
}
