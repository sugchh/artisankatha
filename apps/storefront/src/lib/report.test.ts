import { FetchError } from "@medusajs/js-sdk"
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import type { SentEvent } from "./sentry.fixtures"

// The seam is a caught failure in, a log line and a Sentry event out. The
// environment says whether Sentry is on, as on a server, and Sentry records
// each event instead of sending it (sentry.fixtures.ts).
//
// The old file, with this store's setting for dropping the cache and the SDK loaded before the
// cases (ADR 0150).

const sent = vi.hoisted((): SentEvent[] => [])

vi.mock("@sentry/nextjs", async (importOriginal) => {
  const { recordingSentry } = await import("./sentry.fixtures")
  return recordingSentry(await importOriginal(), sent)
})

const SHA = "1ad7ef9c3a7819ce159f8b3281d04e1ba0dbd439"

// Loading the SDK, the settings and the report takes about half a second on a quiet Mac and several
// on a busy one, the first time. So they load here, under a limit of their own, and a case imports
// them again from what is loaded already, inside its five seconds (the old store's Issue 342).
beforeAll(async () => {
  await Promise.all([
    import("@sentry/nextjs"),
    import("./env"),
    import("./sentry"),
    import("./report"),
  ])
}, 60_000)

function stubServerEnv(sentryDsn: string | undefined) {
  vi.stubEnv("NEXT_PHASE", undefined)
  vi.stubEnv("APP_ENV", "test")
  vi.stubEnv("NODE_ENV", "test")
  vi.stubEnv("MEDUSA_BACKEND_URL", "http://localhost:9000")
  vi.stubEnv("MEDUSA_PUBLISHABLE_KEY", "pk_01HXYZ0123456789ABCDEFGHJK")
  vi.stubEnv("REVALIDATE_SECRET", "a-test-secret-of-at-least-32-characters")
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost:3000")
  vi.stubEnv("NEXT_PUBLIC_MEDIA_URL", "http://localhost:9000")
  vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "1x00000000000000000000AA")
  vi.stubEnv("SENTRY_DSN", sentryDsn)
  vi.stubEnv("GIT_SHA", SHA)
}

describe("reportFailure", () => {
  let logged: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    logged = vi.spyOn(console, "error").mockImplementation(() => {})
  })

  afterEach(() => {
    logged.mockRestore()
    vi.unstubAllEnvs()
    vi.resetModules()
  })

  afterAll(async () => {
    const sentry = await import("@sentry/nextjs")
    await sentry.close()
  })

  it("logs the label, the error's name and the backend's status alone, and sends nothing without a DSN", async () => {
    stubServerEnv(undefined)
    const { reportFailure } = await import("./report")

    reportFailure("bag_add_failed", new FetchError("asha@example.com refused", "Bad Gateway", 502))
    await vi.dynamicImportSettled()

    expect(logged).toHaveBeenCalledWith("bag_add_failed", { name: "Error", status: 502 })
    expect(JSON.stringify(logged.mock.calls)).not.toContain("asha@example.com")
    expect(sent).toEqual([])
    // The SDK never started, so nothing could have gone.
    expect((await import("@sentry/nextjs")).getClient()).toBeUndefined()
  })

  it("raises the failure in Sentry under its label, scrubbed, when a DSN is set", async () => {
    stubServerEnv("https://public@sentry.invalid/1")
    const { startSentry } = await import("./sentry")
    const { sentryRuntime } = await import("./env")
    startSentry(sentryRuntime()!)
    const { reportFailure } = await import("./report")

    reportFailure("checkout_confirm_failed", new Error("No cart for asha@example.com"))
    await vi.dynamicImportSettled()
    const sentry = await import("@sentry/nextjs")
    await sentry.flush(2_000)

    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({
      environment: "test",
      release: SHA,
      tags: { label: "checkout_confirm_failed" },
    })
    expect(sent[0].exception?.values?.at(-1)?.value).toBe("No cart for [email]")
  })
})
