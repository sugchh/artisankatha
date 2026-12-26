import { Module } from "@medusajs/framework/utils"

import RefundsModuleService from "./service"

// The refunds module (ADR 0200): the refunds of orders that wait for the operator, in the database, since
// a Redis can be emptied. An order's refunds themselves are Medusa's, in its payment module.
export const REFUNDS_MODULE = "refunds"

export default Module(REFUNDS_MODULE, { service: RefundsModuleService })
