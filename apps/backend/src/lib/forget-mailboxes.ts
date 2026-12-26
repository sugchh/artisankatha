import type { MedusaContainer } from "@medusajs/framework/types"

import { ACCOUNTS_MODULE } from "../modules/accounts"
import type AccountsModuleService from "../modules/accounts/service"
import { stillCounts } from "./pay-limits"

/**
 * Forgets the mailbox of each closed account that holds nothing any more which a payment limit counts (ADR
 * 0215): most often a day after it was closed. The follow-up job asks at every run. The rest of the row says
 * that the account was closed, and names nobody.
 */
export async function forgetMailboxes(container: MedusaContainer, at: Date): Promise<void> {
  const accounts = container.resolve<AccountsModuleService>(ACCOUNTS_MODULE)
  const marked = await accounts.listClosedAccounts({ mailbox_mark: { $ne: null } })
  for (const account of marked) {
    if (await stillCounts(container, account, at)) continue
    await accounts.updateClosedAccounts({ id: account.id, mailbox_mark: null })
  }
}
