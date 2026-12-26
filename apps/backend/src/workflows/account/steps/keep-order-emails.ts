import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { readClosing } from "../../../lib/closing"
import type { CloseAccountInput } from "../close-account"

/**
 * Has each order of the account hold an email that its emails may go to, now that they go by the order alone
 * (ADR 0217). While the account was open they went to the email that it was made with, since a request can
 * give a bag anybody's, and the bag's order takes it (ADR 0139). Such an order gets the account's own. One
 * whose email the operator changed in Admin keeps that. It runs before the bags lose theirs, which tell the
 * two apart.
 */
export const keepOrderEmailsStep = createStep(
  "keep-order-emails",
  async ({ customer_id }: CloseAccountInput, { container }) => {
    const closing = await readClosing(container, customer_id)
    if (!closing?.email || closing.accounts.length === 0) return new StepResponse(undefined)
    const { accounts, email } = closing
    const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
      entity: "order",
      fields: ["id", "email", "cart.email"],
      filters: { customer_id: accounts },
    })
    const orders = data as unknown as Readonly<{
      id: string
      email?: string | null
      cart?: Readonly<{ email?: string | null }> | null
    }>[]
    const others = orders.filter(
      (order) => order.email !== email && order.email === order.cart?.email
    )
    if (others.length > 0) {
      const own = others.map((order) => ({ id: order.id, email }))
      await container.resolve(Modules.ORDER).updateOrders(own)
    }
    return new StepResponse(undefined)
  }
)
