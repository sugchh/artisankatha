import { Module } from "@medusajs/framework/utils"

import CheckoutModuleService from "./service"

// The checkout module (ADR 0137): the payment attempt and its hold in one `payment_attempt` table.
// The hold arithmetic and the content hash sit beside the service as functions; the writes go
// through the workflows under src/workflows/checkout.
export const CHECKOUT_MODULE = "checkout"

export default Module(CHECKOUT_MODULE, { service: CheckoutModuleService })
