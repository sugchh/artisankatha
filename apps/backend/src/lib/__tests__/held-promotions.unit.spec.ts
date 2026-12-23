import { asValue, createContainer } from "@medusajs/framework/awilix"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

import { holdingPromotions } from "../held-promotions"

// The store's own (ADR 0173): the discount of a bag that Pay holds is the shopper's, though the last
// use of its promotion went to somebody else, or the operator ended it, while they paid. The stand-in
// answers as Medusa's promotion module does: it counts all the uses it is given, or refuses them all.

const CONTEXT = { customer_id: "cus_1", customer_email: "asha@example.com" }
const use = (code: string, amount = 100) => ({ code, amount })

/** Medusa's module with these promotions used up, and the uses that it counted. */
function promotionModule(gone: Readonly<Record<string, Error>>) {
  const counted: string[] = []
  const service = {
    counted,
    registerUsage: async (actions: ReturnType<typeof use>[], _context: object) => {
      for (const { code } of actions) if (gone[code]) throw gone[code]
      counted.push(...actions.map(({ code }) => code))
    },
    revertUsage: async (actions: ReturnType<typeof use>[], _context: object) => {
      for (const { code } of actions) counted.splice(counted.indexOf(code), 1)
    },
    // A method of the module that reads the module itself.
    listPromotions() {
      return this.counted
    },
  }
  const warn = jest.fn()
  const container = createContainer() as unknown as MedusaContainer
  container.register({
    [Modules.PROMOTION]: asValue(service),
    [ContainerRegistrationKeys.LOGGER]: asValue({ warn }),
  })
  const held = holdingPromotions(container, "pa_1").resolve(
    Modules.PROMOTION
  ) as unknown as typeof service
  return { service, held, counted, warn }
}

const refused = (words: string) => new MedusaError(MedusaError.Types.NOT_ALLOWED, words)
const USED_UP = refused("Promotion usage exceeds the budget limit.")

describe("the promotions of a bag that is being paid for", () => {
  it("counts each use as Medusa does while there are uses left", async () => {
    const { held, counted, warn } = promotionModule({})

    await held.registerUsage([use("MONSOON"), use("WAY")], CONTEXT)

    expect(counted).toEqual(["MONSOON", "WAY"])
    expect(held.listPromotions()).toEqual(["MONSOON", "WAY"])
    expect(warn).not.toHaveBeenCalled()
  })

  it("lets a use go that is gone or ended meanwhile, counts the others, and says so once in the log", async () => {
    const ended = refused("Promotion LAMP is not active.")
    const { held, counted, warn } = promotionModule({ MONSOON: USED_UP, LAMP: ended })

    await held.registerUsage([use("MONSOON"), use("WAY"), use("MONSOON"), use("LAMP")], CONTEXT)

    expect(counted).toEqual(["WAY"])
    expect(warn.mock.calls).toEqual([
      ["promotion kept past its end attempt_id=pa_1 codes=MONSOON,LAMP"],
    ])
  })

  it("takes back only the uses it counted, when the order isn't made after all", async () => {
    const { held, counted } = promotionModule({ MONSOON: USED_UP })
    counted.push("MONSOON")
    await held.registerUsage([use("MONSOON"), use("WAY")], CONTEXT)

    await held.revertUsage([use("MONSOON"), use("WAY")], CONTEXT)

    // The use that another shopper had stays counted.
    expect(counted).toEqual(["MONSOON"])
  })

  it("passes on any other failure, such as a database that doesn't answer", async () => {
    const { held } = promotionModule({ MONSOON: new Error("connection lost") })

    await expect(held.registerUsage([use("MONSOON")], CONTEXT)).rejects.toThrow("connection lost")
  })
})
