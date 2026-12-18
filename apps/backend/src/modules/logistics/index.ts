import { Module } from "@medusajs/framework/utils"

import LogisticsModuleService from "./service"

// The logistics module (ADR 0141): an order's shipments through Shiprocket in one `shipment` table,
// each holding what a shipment needs before Medusa's fulfilment exists, and the rules of a shipment
// beside the service as functions (./shipping.ts). Its workflows live under src/workflows/logistics,
// and Shiprocket's client and fulfilment provider in src/modules/shiprocket.
export const LOGISTICS_MODULE = "logistics"

export default Module(LOGISTICS_MODULE, { service: LogisticsModuleService })
