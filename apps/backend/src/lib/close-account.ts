import {
  PAYMENT_HOLD_MINUTES,
  REFUND_WORKING_DAYS,
  formatDay,
  formatISTTime,
  istDate,
} from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

import { CHECKOUT_MODULE } from "../modules/checkout"
import type CheckoutModuleService from "../modules/checkout/service"
import { findUnsettled, type Unsettled } from "../modules/checkout/unsettled"
import { closeAccountWorkflow } from "../workflows/account/close-account"
import { now } from "./clock"
import { closedAmong } from "./closed-accounts"
import { findOrderless } from "./orderless"
import { underEmailLock } from "./password-identity"

// Closing an account (ADR 0215): what Admin's Delete on a customer does, in place of Medusa's own route,
// which only marks the customer as deleted. It is for good, so nothing of it is undone. A Delete that
// stopped halfway leaves the customer in Admin, and the next one finishes it.

/**
 * Closes the account of a customer, or erases a guest's record. It runs under the lock that every account
 * route takes for the email, so nobody registers, signs in with Google or saves a password meanwhile. A
 * second Delete waits there, and finds nothing left to do.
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

/** A customer that is being closed. One that Medusa's own Delete only marked as deleted is read too. */
export type Closing = Readonly<{
  id: string
  email: string | null
  /** Whether it is an account, and not a guest's record. */
  has_account: boolean
  /** The customers that go: itself, and for an account the guests' records of its email. */
  records: string[]
}>

/** Reads a customer that is being closed, or null when none is there any more. */
export async function readClosing(
  container: MedusaContainer,
  customerId: string
): Promise<Closing | null> {
  const customers = container.resolve(Modules.CUSTOMER)
  const read = { select: ["id", "email", "has_account"], withDeleted: true }
  const [customer] = await customers.listCustomers({ id: customerId }, { ...read, take: 1 })
  if (!customer) return null
  const { id, email, has_account } = customer
  const guests =
    has_account && email ? await customers.listCustomers({ email, has_account: false }, read) : []
  return {
    ...{ id, email: email || null, has_account },
    records: [id, ...guests.map((guest) => guest.id)],
  }
}

/** The bags of these customers, those that became orders among them. */
export async function bagsOf(
  container: MedusaContainer,
  customerIds: readonly string[]
): Promise<string[]> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "cart",
    fields: ["id"],
    filters: { customer_id: [...customerIds] },
  })
  return data.map(({ id }) => id)
}

/**
 * Refuses to close an account with a payment that isn't over: one that can still be made or make its order,
 * or that is going back to the shopper. Whoever asks holds the lock that a press of Pay is counted under.
 */
export async function refuseWhileUnsettled(
  container: MedusaContainer,
  { records }: Pick<Closing, "records">
): Promise<void> {
  const bags = await bagsOf(container, records)
  if (bags.length === 0) return
  const attempts = await container
    .resolve<CheckoutModuleService>(CHECKOUT_MODULE)
    .listPaymentAttempts({ cart_id: bags })
  const [orderless] = await findOrderless(container, attempts)
  const left: Unsettled | null = orderless
    ? { kind: "open", attempt_id: orderless.id }
    : findUnsettled(attempts, now())
  if (left)
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `Nothing was deleted. ${why(left)}`)
}

/** What keeps the account, and what the operator does. */
function why(left: Unsettled): string {
  const which = `(attempt ${left.attempt_id})`
  switch (left.kind) {
    case "open":
      return `A payment of this shopper's is open or being checked, and can still become an order ${which}. Press Delete again once it is over, most often within ${PAYMENT_HOLD_MINUTES} minutes.`
    case "may_arrive": {
      const until = `${formatISTTime(left.until)} on ${formatDay(istDate(left.until))}`
      return `This shopper started a payment that hasn't come and still could ${which}. The store looks out for it for a day, or until ${until} when a try to pay failed. Press Delete again after that.`
    }
    case "going_back":
      return `A payment of this shopper's that made no order is on its way back to them ${which}. Press Delete again once it has arrived: Razorpay takes ${REFUND_WORKING_DAYS}.`
    case "not_sent_back":
      return `A payment of this shopper's that made no order hasn't gone back to them ${which}. See to that refund first, then press Delete again.`
  }
}
