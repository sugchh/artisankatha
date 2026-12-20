import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { captureError } from "../sentry"

// The store's own (ADR 0150): while every run of the job that finishes late payments stops before its
// visits, no attempt fails, and nothing but this report would say so. setup.js stands in for the job
// in every other suite, so this one reads the real file.
const { default: reconcilePaymentAttemptsJob } = jest.requireActual<
  typeof import("../../jobs/reconcile-payment-attempts")
>("../../jobs/reconcile-payment-attempts")

jest.mock("../sentry", () => ({ captureError: jest.fn() }))

it("reports a run that stops before its visits, with no attempt's id, and still throws", async () => {
  const errors: string[] = []
  const gone = new Error("Connection terminated unexpectedly")
  const parts: Record<string, unknown> = {
    [Modules.LOCKING]: { execute: () => Promise.reject(gone) },
    [ContainerRegistrationKeys.LOGGER]: { error: (line: string) => void errors.push(line) },
  }

  await expect(
    reconcilePaymentAttemptsJob({ resolve: (name: string) => parts[name] } as never)
  ).rejects.toBe(gone)

  expect(errors).toEqual(["reconcile_failed attempt_id=none cause=Error"])
  expect(captureError).toHaveBeenCalledWith(gone, { label: "reconcile_failed", attempt_id: "none" })
})
