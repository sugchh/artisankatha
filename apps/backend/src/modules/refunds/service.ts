import { MedusaService } from "@medusajs/framework/utils"

import WaitingRefund from "./models/waiting-refund"

// The generated reads and writes of `waiting_refund`, and nothing else (ADR 0200).
export default class RefundsModuleService extends MedusaService({ WaitingRefund }) {}

/** A waiting_refund row as the generated service answers it. */
export type WaitingRefundRow = Awaited<
  ReturnType<RefundsModuleService["listWaitingRefunds"]>
>[number]
