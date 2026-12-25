import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import * as standIn from "../../jobs/finish-follow-ups"
import { captureError } from "../sentry"

// The store's own (ADR 0168): a run that stops before it sends anything has no order to name, and
// while every run stops nothing but this report would say so. setup.js stands in for the job in every
// suite, so the real file is read past it.
const real = jest.requireActual<typeof import("../../jobs/finish-follow-ups")>(
  "../../jobs/finish-follow-ups"
)

jest.mock("../sentry", () => ({ captureError: jest.fn() }))

it("runs every five minutes, and only a stand-in of its name does in the tests", async () => {
  expect(real.config).toEqual({ name: "finish-follow-ups", schedule: "20 3-59/5 * * * *" })
  expect(standIn.config).toEqual(real.config)
  // With nothing in the container, the real job would throw.
  await expect(standIn.default({} as never)).resolves.toBeUndefined()
})

it("reports a run that stops before its first email, and still throws", async () => {
  const errors: string[] = []
  const gone = new Error("Connection terminated unexpectedly")
  const parts: Record<string, unknown> = {
    [Modules.LOCKING]: { execute: () => Promise.reject(gone) },
    [ContainerRegistrationKeys.LOGGER]: { error: (line: string) => void errors.push(line) },
  }

  await expect(real.default({ resolve: (name: string) => parts[name] } as never)).rejects.toBe(gone)

  expect(errors).toEqual(["follow_ups_failed attempt_id=none cause=Error"])
  expect(captureError).toHaveBeenCalledWith(gone, {
    label: "follow_ups_failed",
    attempt_id: "none",
  })
})
