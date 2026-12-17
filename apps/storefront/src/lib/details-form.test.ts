import { describe, expect, it } from "vitest"

import {
  detailsPath,
  googleAnswerPath,
  googleRefusalOf,
  passwordStepOf,
  passwordStepPath,
} from "./details-form"

// What Your details says back, the store's own cases (ADR 0136): the old store has no test of its
// own for this file. Each answer comes back in the address by its key alone, and a key the page
// doesn't know reads as none.

describe("the details form's answer", () => {
  it("goes back to Your details with its key", () => {
    expect(detailsPath("saved")).toBe("/account/details?details=saved")
    expect(detailsPath("phone")).toBe("/account/details?details=phone")
  })
})

describe("Change password's step", () => {
  it("goes back to Your details with its step", () => {
    expect(passwordStepPath("change")).toBe("/account/details?password=change")
    expect(passwordStepPath("rate_limited")).toBe("/account/details?password=rate_limited")
  })

  it("reads the step asked for, the link sent and Forgot's refusals, and nothing else", () => {
    expect(passwordStepOf("change")).toBe("change")
    expect(passwordStepOf("sent")).toBe("sent")
    expect(passwordStepOf(["turnstile_failed", "sent"])).toBe("turnstile_failed")
    expect(passwordStepOf("failed")).toBe("failed")
    expect(passwordStepOf("email_invalid")).toBe("email_invalid")
    expect(passwordStepOf("toString")).toBeNull()
    expect(passwordStepOf(undefined)).toBeNull()
  })
})

describe("Connect Google's answer", () => {
  it("lands on Your details itself once Google joined, else with the refusal's key and no email", () => {
    expect(googleAnswerPath("connected")).toBe("/account/details")
    expect(googleAnswerPath("other_email")).toBe("/account/details?google=other_email")
    expect(googleAnswerPath("failed")).toBe("/account/details?google=failed")
  })

  it("reads the two refusals back, and nothing else", () => {
    expect(googleRefusalOf("other_email")).toBe("other_email")
    expect(googleRefusalOf(["failed"])).toBe("failed")
    expect(googleRefusalOf("connected")).toBeNull()
    expect(googleRefusalOf(undefined)).toBeNull()
  })
})
