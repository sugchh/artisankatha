import { MedusaService } from "@medusajs/framework/utils"

import Shipment from "./models/shipment"

// The generated reads and writes of `shipment`, and nothing else (ADR 0141). Create shipment's
// steps live in src/workflows/logistics, and the read the Order operations widget answers with
// beside this file in ./operations.ts.
export default class LogisticsModuleService extends MedusaService({ Shipment }) {}

/** A shipment row as the generated service answers it. */
export type ShipmentRow = Awaited<ReturnType<LogisticsModuleService["listShipments"]>>[number]
