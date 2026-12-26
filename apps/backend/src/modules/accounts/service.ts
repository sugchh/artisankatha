import { MedusaService } from "@medusajs/framework/utils"

import ClosedAccount from "./models/closed-account"

// The generated reads and writes of `closed_account`, and nothing else (ADR 0215).
export default class AccountsModuleService extends MedusaService({ ClosedAccount }) {}
