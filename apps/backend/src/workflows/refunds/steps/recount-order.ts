import {
  BigNumber,
  MathBN,
  Modules,
  createRawPropertiesFromBigNumber,
} from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

type Totals = Record<string, unknown> &
  Readonly<{ transaction_total: number; current_order_total: number }>

/** Medusa's order module as it runs. Its type leaves out what it has for each of its records. */
type OrderSums = Readonly<{
  retrieveOrder: (
    id: string,
    config: { select: string[]; relations: string[] }
  ) => Promise<{ version: number; transactions?: { amount: number }[] }>
  listOrderSummaries: (filters: {
    order_id: string
    version: number
  }) => Promise<{ id: string; totals: Totals }[]>
  updateOrderSummaries: (summary: { id: string; totals: object }) => Promise<unknown>
}>

// Has the order's newest summary say what its transactions come to (ADR 0170). Medusa adds each
// transaction to the summary of the version that the order has at that moment, and takes it off the
// same one. So a refund that was undone after its credit had made a new version, and is then written
// again, counts twice in the newest: Admin showed its amount as outstanding.
export const recountOrderStep = createStep(
  "recount-order",
  async ({ order_id }: Readonly<{ order_id: string }>, { container }) => {
    const orders = container.resolve(Modules.ORDER) as unknown as OrderSums
    const { version, transactions } = await orders.retrieveOrder(order_id, {
      select: ["id", "version"],
      relations: ["transactions"],
    })
    const [summary] = await orders.listOrderSummaries({ order_id, version })
    const held = MathBN.sum(0, ...(transactions ?? []).map(({ amount }) => amount))
    if (!summary || MathBN.eq(summary.totals.transaction_total, held))
      return new StepResponse(false)
    const totals = {
      ...summary.totals,
      transaction_total: new BigNumber(held),
      pending_difference: new BigNumber(MathBN.sub(summary.totals.current_order_total, held)),
    }
    createRawPropertiesFromBigNumber(totals)
    await orders.updateOrderSummaries({ id: summary.id, totals })
    return new StepResponse(true)
  }
)
