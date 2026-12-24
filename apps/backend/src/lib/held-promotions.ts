import { asValue } from "@medusajs/framework/awilix"
import type {
  IPromotionModuleService,
  MedusaContainer,
  PromotionDTO,
} from "@medusajs/framework/types"
import {
  CampaignBudgetType,
  ContainerRegistrationKeys,
  MathBN,
  MedusaError,
  Modules,
} from "@medusajs/framework/utils"

import { now } from "./clock"

// The promotions of a bag that is being paid for (ADR 0173). Pay shows a total with the discount in
// it and holds that total for the hold's minutes, as it holds the pieces. Medusa counts a promotion's
// use only as it makes the order, and refuses the order when the last use has gone to another shopper
// meanwhile, or the operator ended the promotion. So a promotion that went while a shopper's hold ran
// is kept for that shopper, when they paid before the hold was over: the order is made at the price
// they paid, and the use is let go, uncounted. For anybody else a promotion that is gone is gone: no
// order is made of it, and the attempt's money goes back.

type Usage = Parameters<IPromotionModuleService["registerUsage"]>
type Use = Usage[0][number]
type Shopper = Usage[1]

/** The code of the refusal of an order whose promotion is gone, which Medusa's workflows keep. */
export const PROMOTION_GONE = "promotion_gone"

/** What the promotion module says of a use that it has none left of, or whose promotion has ended. */
const isGone = (error: unknown) =>
  MedusaError.isMedusaError(error) && error.type === MedusaError.Types.NOT_ALLOWED

/** An attempt whose order is being made. */
export type HeldFor = Readonly<{
  attempt_id: string
  /**
   * The end of the hold that its shopper paid in, or null when they paid after it, or in cash: then
   * nothing is kept for them. Asked only when a promotion is gone.
   */
  keptUntil: () => Promise<Date | null>
}>

/**
 * The container that an attempt's order is made in: its promotion module lets a use go that is kept
 * for the shopper, and refuses the order otherwise (`PROMOTION_GONE`).
 */
export function holdingPromotions(
  container: MedusaContainer,
  { attempt_id, keptUntil }: HeldFor
): MedusaContainer {
  const service = container.resolve(Modules.PROMOTION)
  const counted: Use[] = []

  /** Counts these uses together, as Medusa does, or none of them when one is gone. */
  const count = async (uses: Use[], shopper: Shopper) => {
    try {
      await service.registerUsage(uses, shopper)
      counted.push(...uses)
      return true
    } catch (error) {
      if (!isGone(error)) throw error
      return false
    }
  }
  const takeBack = async (shopper: Shopper) => {
    if (counted.length > 0) await service.revertUsage(counted.splice(0), shopper)
  }

  const held = {
    async registerUsage(uses: Use[], shopper: Shopper) {
      if (await count(uses, shopper)) return
      const until = await keptUntil()
      const gone: Use[][] = []
      for (const code of until ? new Set(uses.map((use) => use.code)) : []) {
        const own = uses.filter((use) => use.code === code)
        if (!(await count(own, shopper))) gone.push(own)
      }
      if (!until || !(await wentInTime(service, gone, shopper, until))) {
        await takeBack(shopper)
        const why = "A promotion of this bag has ended, or its last use has gone"
        throw new MedusaError(MedusaError.Types.NOT_ALLOWED, why, PROMOTION_GONE)
      }
      if (gone.length === 0) return
      const codes = gone.map(([use]) => use!.code).join(",")
      container
        .resolve(ContainerRegistrationKeys.LOGGER)
        .warn(`promotion kept past its end attempt_id=${attempt_id} codes=${codes}`)
    },
    revertUsage: (_uses: Use[], shopper: Shopper) => takeBack(shopper),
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

type Moment = Date | string

/** What the promotion module's rows say of when a promotion went. Its own types leave the dates out. */
type PromotionRow = PromotionDTO &
  Readonly<{
    updated_at: Moment
    deleted_at?: Moment | null
    campaign?: Readonly<{ updated_at: Moment; budget?: Readonly<{ updated_at: Moment }> | null }>
  }>

/**
 * Whether each of these promotions went before a hold was over, so while it ran: the start had looked
 * at them. An account has one hold at a time, so it gets one order at most out of a promotion's end.
 */
async function wentInTime(
  service: IPromotionModuleService,
  gone: readonly Use[][],
  shopper: Shopper,
  until: Date
): Promise<boolean> {
  if (gone.length === 0) return true
  const rows = (await service.listPromotions(
    { code: gone.map(([use]) => use!.code) },
    {
      relations: ["campaign", "campaign.budget", "campaign.budget.usages"],
      order: { created_at: "DESC" },
      withDeleted: true,
    }
  )) as PromotionRow[]
  return gone.every((uses) => {
    const named = rows.filter(({ code }) => code === uses[0]!.code)
    // The code of a deleted promotion can be another one's since.
    const row = named.find(({ deleted_at }) => !deleted_at) ?? named[0]
    return !!row && !isUsedUpByThemselves(row, uses, shopper) && wentAt(row) <= until
  })
}

/**
 * When a promotion went. Its rows keep no such moment for a last use or a change in Admin, so the last
 * write to them stands for it: it is never too early, and a later write only makes the store stricter.
 */
function wentAt({ status, updated_at, deleted_at, campaign }: PromotionRow): Date {
  if (deleted_at) return new Date(deleted_at)
  if (status !== "active") return new Date(updated_at)
  const over = campaign?.ends_at && new Date(campaign.ends_at)
  if (over && over <= now()) return over
  const writes = [updated_at, campaign?.updated_at, campaign?.budget?.updated_at]
  return new Date(Math.max(...writes.flatMap((at) => (at ? [new Date(at).getTime()] : []))))
}

/**
 * Whether the promotion limits what each shopper may use, and this one's use is gone. Only an order of
 * the shopper's own can have taken it, so it is never kept for them.
 */
function isUsedUpByThemselves(
  { campaign }: PromotionRow,
  uses: readonly Use[],
  shopper: Shopper
): boolean {
  const budget = campaign?.budget
  const isSpend = budget?.type === CampaignBudgetType.SPEND_BY_ATTRIBUTE
  if (!budget?.limit || !(isSpend || budget.type === CampaignBudgetType.USE_BY_ATTRIBUTE)) {
    return false
  }
  const who = shopper[budget.attribute as keyof Shopper]
  const used = budget.usages?.find(({ attribute_value }) => attribute_value === who)?.used ?? 0
  const asked = isSpend ? MathBN.sum(...uses.map(({ amount }) => amount)) : 1
  return MathBN.gt(MathBN.add(used, asked), budget.limit)
}

/**
 * Takes the promotions that the operator deleted off a cart's links. Medusa keeps such a link, reads
 * nothing at its end, and can't make an order of the cart (2.23.1). The discount stays on the lines.
 */
export async function unlinkDeletedPromotions(
  container: MedusaContainer,
  cartId: string
): Promise<void> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "cart_promotion",
    fields: ["promotion_id"],
    filters: { cart_id: cartId },
  })
  const linked = data.map(({ promotion_id }) => String(promotion_id))
  if (linked.length === 0) return
  const found = await container
    .resolve(Modules.PROMOTION)
    .listPromotions({ id: linked }, { select: ["id"] })
  const deleted = linked.filter((id) => !found.some((promotion) => promotion.id === id))
  if (deleted.length === 0) return
  await container.resolve(ContainerRegistrationKeys.LINK).dismiss(
    deleted.map((promotion_id) => ({
      [Modules.CART]: { cart_id: cartId },
      [Modules.PROMOTION]: { promotion_id },
    }))
  )
}
