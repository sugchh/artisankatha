import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { bagsOf, readClosing } from "../../../lib/close-account"
import type { CloseAccountInput } from "../close-account"

/** As long as a payment that settles waits for a bag, which it holds while it makes the order. */
const WAIT_S = 30

/**
 * Takes the email and the addresses out of every bag of the account, those that became orders too (ADR
 * 0215). The bags stay with their pieces and with Medusa's id of the customer that was, since the payment
 * limits count its attempts by them. Each bag is taken under its own lock, so a change that is on its way
 * ends first.
 *
 * Medusa writes an address of a bag as a new row and leaves the one before it, which no bag names and nobody
 * can read (2.23.1). Nothing says whose such a row was, so all of them go, whoever typed them.
 */
export const eraseBagsStep = createStep(
  "erase-bags",
  async ({ customer_id }: CloseAccountInput, { container }) => {
    const closing = await readClosing(container, customer_id)
    if (!closing) return new StepResponse(undefined)
    const bags = await bagsOf(container, closing.records)
    const erase = () =>
      container.resolve(ContainerRegistrationKeys.PG_CONNECTION).transaction(async (trx) => {
        await trx("cart")
          .whereIn("customer_id", closing.records)
          .update({ email: null, shipping_address_id: null, billing_address_id: null })
        await trx.raw(
          `delete from cart_address address
           where not exists (select 1 from cart where cart.shipping_address_id = address.id)
             and not exists (select 1 from cart where cart.billing_address_id = address.id)`
        )
      })
    const locks = container.resolve(Modules.LOCKING)
    await (bags.length > 0 ? locks.execute(bags, erase, { timeout: WAIT_S }) : erase())
    return new StepResponse(undefined)
  }
)
