import type { INotificationModuleService } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { readClosing } from "../../../lib/close-account"
import type { CloseAccountInput } from "../close-account"

/** Medusa's Notification module as it runs. Its type leaves out that it deletes a row (Medusa 2.23.1). */
type NotificationRows = INotificationModuleService &
  Readonly<{
    deleteNotifications: (
      about: Readonly<{ resource_type: string; resource_id: string[] }>
    ) => Promise<unknown>
  }>

/**
 * Erases the copies of the emails about the account itself, then the customer, whose addresses and groups
 * the database deletes with it (ADR 0215). The customer is the last to go: until then Admin shows it, and
 * its Delete can be pressed again.
 */
export const eraseCustomerStep = createStep(
  "erase-customer",
  async ({ customer_id }: CloseAccountInput, { container }) => {
    const closing = await readClosing(container, customer_id)
    if (!closing) return new StepResponse(undefined)
    const { records } = closing
    await (
      container.resolve(Modules.NOTIFICATION) as unknown as NotificationRows
    ).deleteNotifications({ resource_type: "customer", resource_id: records })
    await container.resolve(Modules.CUSTOMER).deleteCustomers(records)
    return new StepResponse(undefined)
  }
)
