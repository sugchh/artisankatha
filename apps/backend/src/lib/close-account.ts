import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"

import { closeAccountWorkflow } from "../workflows/account/close-account"
import { closedAmong } from "./closed-accounts"
import { readClosing } from "./closing"
import { underEmailLock } from "./password-identity"

/**
 * Closes the account of a customer, or erases a guest's record (ADR 0215): what Admin's Delete on a customer
 * does. It is for good, so nothing of it is undone. A Delete that stopped halfway leaves the customer in
 * Admin, and the next one finishes it. It runs under the lock that every account route takes for the email,
 * so nobody registers, signs in with Google or saves a password meanwhile. A second Delete waits there, and
 * finds nothing left to do.
 */
export async function closeAccount(container: MedusaContainer, customerId: string): Promise<void> {
  const customer = await readClosing(container, customerId)
  if (!customer) {
    if ((await closedAmong(container, [customerId])).has(customerId)) return
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Customer with id: ${customerId} not found`)
  }
  const erase = async () => {
    await closeAccountWorkflow(container).run({ input: { customer_id: customerId } })
  }
  await (customer.email ? underEmailLock(container, customer.email, erase) : erase())
}
