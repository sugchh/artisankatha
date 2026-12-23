import { asValue } from "@medusajs/framework/awilix"
import type { IPromotionModuleService, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

type Usage = Parameters<IPromotionModuleService["registerUsage"]>
type Use = Usage[0][number]

/** What the promotion module says of a use that it has none left of, or whose promotion has ended. */
const isGone = (error: unknown) =>
  MedusaError.isMedusaError(error) && error.type === MedusaError.Types.NOT_ALLOWED

/**
 * The container that an attempt's order is made in, where the promotions of its bag stay the
 * shopper's (ADR 0173). Pay showed a total with the discount in it and held that total, as it holds
 * the pieces. Medusa counts a promotion's use only as it makes the order, and refuses the order when
 * the last use went to another shopper meanwhile, or the operator ended the promotion: the money was
 * taken, and every try for three days failed alike. Here such a use is let go, uncounted, and the
 * order is made at the price that was paid. A promotion can so be used once more than its limit for
 * each shopper who was paying as the last use went.
 */
export function holdingPromotions(container: MedusaContainer, attemptId: string): MedusaContainer {
  const service = container.resolve(Modules.PROMOTION)
  const counted: Use[] = []

  /** Counts these uses together, as Medusa does, or none of them when one is gone. */
  const count = async (uses: Use[], context: Usage[1]) => {
    try {
      await service.registerUsage(uses, context)
      counted.push(...uses)
      return true
    } catch (error) {
      if (!isGone(error)) throw error
      return false
    }
  }

  const held = {
    async registerUsage(uses: Use[], context: Usage[1]) {
      if (await count(uses, context)) return
      const gone: string[] = []
      for (const code of new Set(uses.map((use) => use.code))) {
        const own = uses.filter((use) => use.code === code)
        if (!(await count(own, context))) gone.push(code)
      }
      container
        .resolve(ContainerRegistrationKeys.LOGGER)
        .warn(`promotion kept past its end attempt_id=${attemptId} codes=${gone.join(",")}`)
    },
    async revertUsage(_uses: Use[], context: Usage[1]) {
      if (counted.length > 0) await service.revertUsage(counted.splice(0), context)
    },
  }
  const scope = container.createScope()
  scope.register(
    Modules.PROMOTION,
    asValue(
      new Proxy(service, {
        get(target, key) {
          if (Object.hasOwn(held, key)) return held[key as keyof typeof held]
          const value: unknown = Reflect.get(target, key)
          return typeof value === "function" ? value.bind(target) : value
        },
      })
    )
  )
  return scope as MedusaContainer
}
