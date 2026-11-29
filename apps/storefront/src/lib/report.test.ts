import { FetchError } from "@medusajs/js-sdk"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { reportFailure } from "./report"

// The old repo's first case of lib/report.test.ts, without its Sentry part, which waits for the
// slice that brings Sentry with the old file.
describe("reportFailure", () => {
  let logged: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    logged = vi.spyOn(console, "error").mockImplementation(() => {})
  })

  afterEach(() => {
    logged.mockRestore()
  })

  it("logs the label, the error's name and the backend's status alone", () => {
    reportFailure("bag_add_failed", new FetchError("asha@example.com refused", "Bad Gateway", 502))

    expect(logged).toHaveBeenCalledWith("bag_add_failed", { name: "Error", status: 502 })
    expect(JSON.stringify(logged.mock.calls)).not.toContain("asha@example.com")
  })
})
