import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest"

import type { SentEvent } from "./lib/sentry.fixtures"

// The seam is Next's start-up hook and its request-error hook: `register`
// parses the environment, so a server with a bad configuration refuses to
// start instead of failing its first request, and starts Sentry when a DSN
// is set; `onRequestError` hands a server error to Sentry. Sentry records
// each event instead of sending it (lib/sentry.fixtures.ts).
//
// The old file, with this store's setting for dropping the cache, a query string on the request, and
// the SDK loaded before the cases (ADR 0150).

const sent = vi.hoisted((): SentEvent[] => [])

vi.mock("@sentry/nextjs", async (importOriginal) => {
  const { recordingSentry } = await import("./lib/sentry.fixtures")
  return recordingSentry(await importOriginal(), sent)
})

const SHA = "1ad7ef9c3a7819ce159f8b3281d04e1ba0dbd439"
const TOKEN = "eyJvIjoib3JkZXJfMDEifQ.q1w2-E3r4_T5y6"

// Loading the SDK, the settings and this file takes about half a second on a quiet Mac and several
// on a busy one, the first time. So they load here, under a limit of their own, and a case imports
// them again from what is loaded already, inside its five seconds (the old store's Issue 342).
beforeAll(async () => {
  await Promise.all([
    import("@sentry/nextjs"),
    import("./lib/env"),
    import("./lib/sentry"),
    import("./instrumentation"),
  ])
}, 60_000)

function stubValidEnv() {
  vi.stubEnv("NEXT_RUNTIME", "nodejs")
  vi.stubEnv("NEXT_PHASE", undefined)
  vi.stubEnv("APP_ENV", "development")
  vi.stubEnv("NODE_ENV", "test")
  vi.stubEnv("MEDUSA_BACKEND_URL", "http://localhost:9000")
  vi.stubEnv("MEDUSA_PUBLISHABLE_KEY", "pk_01HXYZ0123456789ABCDEFGHJK")
  vi.stubEnv("REVALIDATE_SECRET", "a-test-secret-of-at-least-32-characters")
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost:3000")
  vi.stubEnv("NEXT_PUBLIC_MEDIA_URL", "http://localhost:9000")
  vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "1x00000000000000000000AA")
  vi.stubEnv("SENTRY_DSN", undefined)
  vi.stubEnv("GIT_SHA", undefined)
}

describe("register", () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.resetModules()
  })

  it("refuses to start on an invalid environment", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs")
    vi.stubEnv("NEXT_PHASE", undefined)
    vi.stubEnv("APP_ENV", "production")
    vi.stubEnv("MEDUSA_BACKEND_URL", undefined)
    vi.stubEnv("MEDUSA_PUBLISHABLE_KEY", undefined)
    const { register } = await import("./instrumentation")

    await expect(register()).rejects.toThrow(/Invalid storefront environment/)
  })

  it("starts on a valid one, and leaves Sentry off without a DSN", async () => {
    stubValidEnv()
    const { register, onRequestError } = await import("./instrumentation")
    const sentry = await import("@sentry/nextjs")

    await expect(register()).resolves.toBeUndefined()
    expect(sentry.getClient()).toBeUndefined()
    await onRequestError(new Error("boom"), requestTo("/shop"), contextOf("/shop"))
    expect(sent).toEqual([])
  })
})

describe("onRequestError with Sentry on", () => {
  afterAll(async () => {
    const sentry = await import("@sentry/nextjs")
    await sentry.close()
    vi.unstubAllEnvs()
    vi.resetModules()
  })

  it("sends the server error with the environment and the release, scrubbed of the order link's token and the request", async () => {
    stubValidEnv()
    vi.stubEnv("APP_ENV", "test")
    vi.stubEnv("SENTRY_DSN", "https://public@sentry.invalid/1")
    vi.stubEnv("GIT_SHA", SHA)
    const { register, onRequestError } = await import("./instrumentation")
    const sentry = await import("@sentry/nextjs")
    await register()

    await onRequestError(
      new Error("Order lookup failed for asha@example.com"),
      requestTo(`/order/${TOKEN}?code=4/0Ab-google`),
      contextOf("/order/[token]")
    )
    await sentry.flush(2_000)

    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({
      environment: "test",
      release: SHA,
      transaction: "GET /order/[token]",
      contexts: { nextjs: { request_path: "/order/[token]", router_path: "/order/[token]" } },
    })
    expect(sent[0].exception?.values?.at(-1)?.value).toBe("Order lookup failed for [email]")
    expect(sent[0].request).toBeUndefined()
    expect(sent[0].user).toBeUndefined()
    expect(JSON.stringify(sent[0])).not.toContain(TOKEN)
    expect(JSON.stringify(sent[0])).not.toContain("4/0Ab-google")
  })
})

function requestTo(path: string) {
  return {
    path,
    method: "GET",
    headers: { referer: `http://localhost:3000${path}`, cookie: "ak_order=secret" },
  }
}

function contextOf(routePath: string) {
  return {
    routerKind: "App Router" as const,
    routePath,
    routeType: "render" as const,
    renderSource: "react-server-components" as const,
    revalidateReason: undefined,
    renderType: "dynamic" as const,
  }
}
