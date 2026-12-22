import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { runFollowUpJob } from "../lib/finish-follow-ups"
import { reportFailure } from "../lib/report"

// The follow-up job (ADR 0164, ADR 0167), every five minutes, under its lock
// (src/lib/finish-follow-ups.ts): the emails that an order is still owed. The schedule reads the same
// in any time zone. An email that fails is reported with its order, and a run that stops before its
// first with none: while every run stops, nothing sends what a lost event left.
export default async function finishFollowUpsJob(container: MedusaContainer) {
  try {
    await runFollowUpJob(container)
  } catch (error) {
    const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
    reportFailure(logger, "follow_ups_failed", { attempt_id: null }, error)
    throw error
  }
}

export const config = {
  name: "finish-follow-ups",
  schedule: "*/5 * * * *",
}
