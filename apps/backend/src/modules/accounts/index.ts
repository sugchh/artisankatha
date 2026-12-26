import { Module } from "@medusajs/framework/utils"

import AccountsModuleService from "./service"

// The accounts module (ADR 0217): the accounts that were closed. One that is open is Medusa's customer.
export const ACCOUNTS_MODULE = "accounts"

export default Module(ACCOUNTS_MODULE, { service: AccountsModuleService })
