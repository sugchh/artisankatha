import { asValue, createContainer } from "@medusajs/framework/awilix"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

import { overrideClock } from "../clock"
import { PROMOTION_GONE, holdingPromotions } from "../held-promotions"

// The store's own (ADR 0194): the discount of a bag that Pay holds is the shopper's, though the last
// use of its promotion went to somebody else, or the operator ended it, while they paid. The stand-in
// answers as Medusa's promotion module does: it counts all the uses it is given, or refuses them all.

const CONTEXT = { customer_id: "cus_1", customer_email: "asha@example.com" }
const use = (code: string, amount = 100) => ({ code, amount })

/** The end of the hold that the shopper paid in, and moments around it. */
const DEADLINE = new Date("2026-12-23T10:10:00Z")
const DURING = "2026-12-23T10:05:00Z"
const AFTER = "2026-12-23T10:15:00Z"
const BEFORE = "2026-12-01T00:00:00Z"

/** A promotion's row as Medusa's module lists it, last written before the hold. */
const row = (code: string, over: Readonly<Record<string, unknown>> = {}) => ({
  ...{ code, status: "active", updated_at: BEFORE, deleted_at: null },
  ...over,
})
type Row = ReturnType<typeof row>

/** Medusa's module with these promotions gone, their rows, and the uses that it counted. */
function promotionModule(
  gone: Readonly<Record<string, Error>>,
  { rows, until = DEADLINE }: Readonly<{ rows?: Row[]; until?: Date | null }> = {}
) {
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
    listPromotions: async () => rows ?? Object.keys(gone).map((code) => row(code)),
    // A method of the module that reads the module itself.
    listCampaigns() {
      return this.counted
    },
  }
  const warn = jest.fn()
  const container = createContainer() as unknown as MedusaContainer
  container.register({
    [Modules.PROMOTION]: asValue(service),
    [ContainerRegistrationKeys.LOGGER]: asValue({ warn }),
  })
  const keptUntil = jest.fn(async () => until)
  const held = holdingPromotions(container, { attempt_id: "pa_1", keptUntil }).resolve(
    Modules.PROMOTION
  ) as unknown as typeof service
  return { service, held, counted, warn, keptUntil }
}

const refused = (words: string) => new MedusaError(MedusaError.Types.NOT_ALLOWED, words)
const USED_UP = refused("Promotion usage exceeds the budget limit.")

describe("the promotions of a bag that is being paid for", () => {
  it("counts each use as Medusa does while there are uses left", async () => {
    const { held, counted, warn, keptUntil } = promotionModule({})

    await held.registerUsage([use("MONSOON"), use("WAY")], CONTEXT)

    expect(counted).toEqual(["MONSOON", "WAY"])
    expect(held.listCampaigns()).toEqual(["MONSOON", "WAY"])
    expect(warn).not.toHaveBeenCalled()
    expect(keptUntil).not.toHaveBeenCalled()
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

  it("lets nothing go for a shopper who paid too late or in cash, and leaves no use counted", async () => {
    const { held, counted, warn } = promotionModule({ MONSOON: USED_UP }, { until: null })

    await expect(held.registerUsage([use("WAY"), use("MONSOON")], CONTEXT)).rejects.toMatchObject({
      code: PROMOTION_GONE,
    })

    expect(counted).toEqual([])
    expect(warn).not.toHaveBeenCalled()
  })

  const budget = (over: Readonly<Record<string, unknown>>) => ({
    updated_at: BEFORE,
    budget: { type: "usage", limit: 1, updated_at: DURING, ...over },
  })
  const each = (type: string, limit: number, used: number, who = CONTEXT.customer_id) =>
    budget({ type, limit, attribute: "customer_id", usages: [{ attribute_value: who, used }] })

  it.each([
    ["its last use went while the hold ran", { campaign: budget({}) }, true],
    ["its last use went after the hold", { campaign: budget({ updated_at: AFTER }) }, false],
    ["its own limit was reached after the hold", { updated_at: AFTER }, false],
    ["it was switched off while the hold ran", { status: "inactive", updated_at: DURING }, true],
    ["it was switched off after the hold", { status: "inactive", updated_at: AFTER }, false],
    ["it was deleted while the hold ran", { deleted_at: DURING, updated_at: AFTER }, true],
    ["it was deleted after the hold", { deleted_at: AFTER }, false],
    [
      "its campaign ended while the hold ran",
      { campaign: { ends_at: DURING, updated_at: AFTER } },
      true,
    ],
    [
      "its campaign ended after the hold",
      { campaign: { ends_at: AFTER, updated_at: BEFORE } },
      false,
    ],
    ["the shopper used up their own use", { campaign: each("use_by_attribute", 1, 1) }, false],
    [
      "the shopper spent their own budget",
      { campaign: each("spend_by_attribute", 250, 100) },
      false,
    ],
    [
      "another shopper used up theirs, and it was switched off",
      { status: "inactive", campaign: each("use_by_attribute", 1, 1, "cus_2") },
      true,
    ],
  ])("knows whether to keep it when %s", async (_when, over, kept) => {
    const restoreClock = overrideClock(() => new Date("2026-12-23T12:00:00Z"))
    const { held, counted } = promotionModule(
      { MONSOON: USED_UP },
      { rows: [row("MONSOON", over)] }
    )

    const made = held.registerUsage([use("MONSOON"), use("WAY"), use("MONSOON")], CONTEXT)
    const answer = await made.then(
      () => "kept",
      ({ code }) => code
    )

    restoreClock()
    expect(answer).toBe(kept ? "kept" : PROMOTION_GONE)
    expect(counted).toEqual(kept ? ["WAY"] : [])
  })

  it("goes by the deleted promotion only while no other one has its code", async () => {
    const rows = [row("MONSOON", { updated_at: AFTER }), row("MONSOON", { deleted_at: DURING })]
    const { held } = promotionModule({ MONSOON: USED_UP }, { rows })

    await expect(held.registerUsage([use("MONSOON")], CONTEXT)).rejects.toMatchObject({
      code: PROMOTION_GONE,
    })
  })
})
