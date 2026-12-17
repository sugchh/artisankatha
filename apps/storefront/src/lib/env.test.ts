import { readFileSync } from "node:fs"
import path from "node:path"

import { afterEach, describe, expect, it, vi } from "vitest"

import { detectPhase, parseStorefrontEnv, type EnvSource, type Phase } from "./env"

// The seam is the pure parser: a source object and a phase in, a frozen env or
// one Error that lists every violation out. `env()` is that same call on
// process.env, once.
//
// Since lesson 120 the security check's cases run (ADR 0135). A development store needs no site
// key, so .env.example holds none: the build's case reads it as unset, and the two cases of
// missing values leave its name out. Production still needs one, never Cloudflare's test key.

const exampleValues = parseExample(readFileSync(path.join(process.cwd(), ".env.example"), "utf8"))
const PUBLISHABLE_KEY = "pk_01HXYZ0123456789ABCDEFGHJK"

// The example file is `NAME=value` lines and comments; this reads it without a
// dependency the storefront does not otherwise have.
function parseExample(text: string): Record<string, string> {
  const values: Record<string, string> = {}
  for (const line of text.split("\n")) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim())
    if (match) values[match[1]] = match[2]
  }
  return values
}

function buildValues(overrides: EnvSource = {}): EnvSource {
  return {
    NEXT_PUBLIC_SITE_URL: exampleValues.NEXT_PUBLIC_SITE_URL,
    NEXT_PUBLIC_MEDIA_URL: exampleValues.NEXT_PUBLIC_MEDIA_URL,
    NEXT_PUBLIC_TURNSTILE_SITE_KEY: exampleValues.NEXT_PUBLIC_TURNSTILE_SITE_KEY,
    ...overrides,
  }
}

function developmentValues(overrides: EnvSource = {}): EnvSource {
  return { ...exampleValues, MEDUSA_PUBLISHABLE_KEY: PUBLISHABLE_KEY, ...overrides }
}

function productionValues(overrides: EnvSource = {}): EnvSource {
  return {
    APP_ENV: "production",
    NODE_ENV: "production",
    MEDUSA_BACKEND_URL: "http://backend:9000",
    MEDUSA_PUBLISHABLE_KEY: PUBLISHABLE_KEY,
    REVALIDATE_SECRET: "a-production-secret-of-at-least-32-characters",
    NEXT_SERVER_ACTIONS_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
    SENTRY_DSN: "https://examplePublicKey@o0.ingest.sentry.io/0",
    NEXT_PUBLIC_SITE_URL: "https://www.artisankatha.com",
    NEXT_PUBLIC_MEDIA_URL: "https://media.artisankatha.com",
    NEXT_PUBLIC_TURNSTILE_SITE_KEY: "0x4AAAAAAAExampleSiteKey",
    NEXT_PUBLIC_CF_BEACON_TOKEN: "0123456789abcdef0123456789abcdef",
    ...overrides,
  }
}

function refusal(source: EnvSource, phase: Phase = "run"): string {
  try {
    parseStorefrontEnv(source, phase)
  } catch (error) {
    expect(error).toBeInstanceOf(Error)
    return (error as Error).message
  }
  throw new Error("expected the environment to be refused")
}

describe("detectPhase", () => {
  it("is the build phase only while next build runs", () => {
    expect(detectPhase({ NEXT_PHASE: "phase-production-build" })).toBe("build")
    expect(detectPhase({ NEXT_PHASE: "phase-development-server" })).toBe("run")
    expect(detectPhase({ NEXT_PHASE: "phase-production-server" })).toBe("run")
    expect(detectPhase({})).toBe("run")
  })
})

describe("parseStorefrontEnv in the build phase", () => {
  it("needs the build values and no server value, so next build runs without secrets", () => {
    expect(parseStorefrontEnv(buildValues(), "build")).toEqual({
      phase: "build",
      appEnv: "development",
      public: {
        siteUrl: exampleValues.NEXT_PUBLIC_SITE_URL,
        mediaUrl: exampleValues.NEXT_PUBLIC_MEDIA_URL,
        turnstileSiteKey: undefined,
        cfBeaconToken: undefined,
      },
    })
  })

  it("never looks at the backend during a build, routable or not", () => {
    const env = parseStorefrontEnv(
      buildValues({ MEDUSA_BACKEND_URL: "http://10.255.255.1:9000" }),
      "build"
    )
    expect(env.phase).toBe("build")
    expect(env).not.toHaveProperty("server")
  })

  it("reports a missing build value", () => {
    const message = refusal({}, "build")
    expect(message).toContain("NEXT_PUBLIC_SITE_URL")
    expect(message).toContain("NEXT_PUBLIC_MEDIA_URL")
  })

  it("does not demand APP_ENV of a production-mode build", () => {
    expect(parseStorefrontEnv(buildValues({ NODE_ENV: "production" }), "build").phase).toBe("build")
  })

  it("still rejects a server value of the wrong shape", () => {
    expect(refusal(buildValues({ MEDUSA_BACKEND_URL: "not a url" }), "build")).toContain(
      "MEDUSA_BACKEND_URL"
    )
  })

  it("returns a frozen env", () => {
    expect(Object.isFrozen(parseStorefrontEnv(buildValues(), "build"))).toBe(true)
  })
})

describe("parseStorefrontEnv in the run phase, development", () => {
  it("accepts the values of .env.example with the publishable key filled in", () => {
    const env = parseStorefrontEnv(developmentValues(), "run")

    expect(env.phase).toBe("run")
    if (env.phase !== "run") return
    expect(env.appEnv).toBe("development")
    expect(env.server).toEqual({
      medusaBackendUrl: exampleValues.MEDUSA_BACKEND_URL,
      medusaPublishableKey: PUBLISHABLE_KEY,
      revalidateSecret: exampleValues.REVALIDATE_SECRET,
      serverActionsEncryptionKey: undefined,
      sentryDsn: undefined,
      release: undefined,
    })
    expect(env.public.siteUrl).toBe(exampleValues.NEXT_PUBLIC_SITE_URL)
    expect(Object.isFrozen(env)).toBe(true)
  })

  it("accepts two media origins, for a machine whose backend keeps new uploads on R2 (ADR-116)", () => {
    const media = "http://localhost:9000,https://pub-example.r2.dev"
    expect(
      parseStorefrontEnv(developmentValues({ NEXT_PUBLIC_MEDIA_URL: media }), "run").public.mediaUrl
    ).toBe(media)
    expect(
      refusal(developmentValues({ NEXT_PUBLIC_MEDIA_URL: "http://localhost:9000,pub-example" }))
    ).toContain("NEXT_PUBLIC_MEDIA_URL")
  })

  it("lists every missing value in one refusal", () => {
    const message = refusal({})
    for (const name of [
      "MEDUSA_BACKEND_URL",
      "MEDUSA_PUBLISHABLE_KEY",
      "NEXT_PUBLIC_SITE_URL",
      "NEXT_PUBLIC_MEDIA_URL",
    ]) {
      expect(message).toContain(name)
    }
  })

  it("demands APP_ENV of a production-mode server, blank counting as unset", () => {
    expect(refusal(developmentValues({ APP_ENV: undefined, NODE_ENV: "production" }))).toContain(
      "APP_ENV"
    )
    expect(refusal(developmentValues({ APP_ENV: "", NODE_ENV: "production" }))).toContain("APP_ENV")
  })

  it("rejects a key that is not a publishable key", () => {
    expect(refusal(developmentValues({ MEDUSA_PUBLISHABLE_KEY: "sk_01HXYZ0123456789" }))).toContain(
      "MEDUSA_PUBLISHABLE_KEY"
    )
  })

  it.skip("slice 79: rejects a beacon token that is not a Web Analytics site's 32 hex characters", () => {
    for (const token of ["0123456789abcdef", '0123456789abcdef0123456789abcde"']) {
      expect(refusal(developmentValues({ NEXT_PUBLIC_CF_BEACON_TOKEN: token }))).toContain(
        "NEXT_PUBLIC_CF_BEACON_TOKEN"
      )
    }
  })

  it.skip("slice 79: treats a blank value as unset", () => {
    const env = parseStorefrontEnv(
      developmentValues({ NEXT_PUBLIC_CF_BEACON_TOKEN: "", SENTRY_DSN: "" }),
      "run"
    )
    // @ts-expect-error slice 79: the public values have no beacon token yet
    expect(env.public.cfBeaconToken).toBeUndefined()
  })

  it.skip("slice 82: checks the shape of the server-action key wherever it is set", () => {
    expect(
      refusal(
        developmentValues({
          NEXT_SERVER_ACTIONS_ENCRYPTION_KEY: Buffer.alloc(10, 1).toString("base64"),
        })
      )
    ).toContain("NEXT_SERVER_ACTIONS_ENCRYPTION_KEY")
  })

  it.skip("slice 79: carries the image's git SHA as the release Sentry reports, and none outside an image", () => {
    const sha = "1ad7ef9c3a7819ce159f8b3281d04e1ba0dbd439"
    const inImage = parseStorefrontEnv(developmentValues({ GIT_SHA: sha }), "run")

    // @ts-expect-error slice 79: the server values have no release yet
    expect(inImage.phase === "run" && inImage.server.release).toBe(sha)
    expect(refusal(developmentValues({ GIT_SHA: "1ad7ef9" }))).toContain("GIT_SHA")
  })
})

describe("parseStorefrontEnv in the run phase, production", () => {
  it.skip("slice 82: accepts a complete production environment", () => {
    const env = parseStorefrontEnv(productionValues(), "run")

    expect(env.phase).toBe("run")
    if (env.phase !== "run") return
    expect(env.appEnv).toBe("production")
    expect(env.server.medusaBackendUrl).toBe("http://backend:9000")
    // @ts-expect-error slice 82: the server values have no server-action key yet
    expect(env.server.serverActionsEncryptionKey).toBe(Buffer.alloc(32, 7).toString("base64"))
    // @ts-expect-error slice 79: the public values have no beacon token yet
    expect(env.public.cfBeaconToken).toBe("0123456789abcdef0123456789abcdef")
  })

  it.skip("slice 82: rejects the development values of .env.example wholesale", () => {
    const message = refusal(developmentValues({ APP_ENV: "production", NODE_ENV: "production" }))

    expect(message).toContain("NEXT_PUBLIC_SITE_URL")
    expect(message).toContain("NEXT_PUBLIC_TURNSTILE_SITE_KEY")
    expect(message).toContain("NEXT_SERVER_ACTIONS_ENCRYPTION_KEY")
    expect(message).toContain("SENTRY_DSN")
  })

  it.skip("slice 79: rejects HTTP and local public URLs", () => {
    expect(
      refusal(productionValues({ NEXT_PUBLIC_SITE_URL: "http://www.artisankatha.com" }))
    ).toContain("NEXT_PUBLIC_SITE_URL")
    expect(
      refusal(productionValues({ NEXT_PUBLIC_MEDIA_URL: "https://localhost:9000" }))
    ).toContain("NEXT_PUBLIC_MEDIA_URL")
    expect(refusal(productionValues({ SENTRY_DSN: "http://o0.ingest.sentry.io/0" }))).toContain(
      "SENTRY_DSN"
    )
  })

  it("rejects a local media origin beside a public one", () => {
    expect(
      refusal(
        productionValues({
          NEXT_PUBLIC_MEDIA_URL: "https://media.artisankatha.com,http://localhost:9000",
        })
      )
    ).toContain("NEXT_PUBLIC_MEDIA_URL")
  })

  it("rejects Cloudflare's test Turnstile site key", () => {
    expect(
      refusal(productionValues({ NEXT_PUBLIC_TURNSTILE_SITE_KEY: "1x00000000000000000000AA" }))
    ).toContain("NEXT_PUBLIC_TURNSTILE_SITE_KEY")
  })

  it("keeps the private backend URL on plain HTTP", () => {
    const env = parseStorefrontEnv(
      productionValues({ MEDUSA_BACKEND_URL: "http://backend:9000" }),
      "run"
    )
    expect(env.phase === "run" && env.server.medusaBackendUrl).toBe("http://backend:9000")
  })

  it.skip("slice 82: requires a base64 AES key of 16, 24 or 32 bytes for server actions", () => {
    expect(refusal(productionValues({ NEXT_SERVER_ACTIONS_ENCRYPTION_KEY: undefined }))).toContain(
      "NEXT_SERVER_ACTIONS_ENCRYPTION_KEY"
    )
    expect(
      refusal(
        productionValues({
          NEXT_SERVER_ACTIONS_ENCRYPTION_KEY: Buffer.alloc(20, 1).toString("base64"),
        })
      )
    ).toContain("NEXT_SERVER_ACTIONS_ENCRYPTION_KEY")
    expect(
      refusal(productionValues({ NEXT_SERVER_ACTIONS_ENCRYPTION_KEY: "not base64!!" }))
    ).toContain("NEXT_SERVER_ACTIONS_ENCRYPTION_KEY")
    for (const bytes of [16, 24]) {
      const env = parseStorefrontEnv(
        productionValues({
          NEXT_SERVER_ACTIONS_ENCRYPTION_KEY: Buffer.alloc(bytes, 1).toString("base64"),
        }),
        "run"
      )
      expect(env.phase).toBe("run")
    }
  })
})

describe("env() and serverEnv()", () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.resetModules()
  })

  function stubProcessEnv(values: EnvSource) {
    for (const name of [
      "NEXT_PHASE",
      "APP_ENV",
      "NODE_ENV",
      "MEDUSA_BACKEND_URL",
      "MEDUSA_PUBLISHABLE_KEY",
      "REVALIDATE_SECRET",
      "NEXT_SERVER_ACTIONS_ENCRYPTION_KEY",
      "SENTRY_DSN",
      "NEXT_PUBLIC_SITE_URL",
      "NEXT_PUBLIC_MEDIA_URL",
      "NEXT_PUBLIC_TURNSTILE_SITE_KEY",
      "NEXT_PUBLIC_CF_BEACON_TOKEN",
    ]) {
      vi.stubEnv(name, values[name])
    }
  }

  it("reads process.env once", async () => {
    stubProcessEnv(developmentValues())
    const { env, serverEnv } = await import("./env")

    const first = env()
    expect(first.phase).toBe("run")
    expect(env()).toBe(first)
    expect(serverEnv().medusaPublishableKey).toBe(PUBLISHABLE_KEY)
  })

  it("refuses to hand out the server values while next build runs", async () => {
    stubProcessEnv(buildValues({ NEXT_PHASE: "phase-production-build" }))
    const { env, serverEnv } = await import("./env")

    expect(env().phase).toBe("build")
    expect(() => serverEnv()).toThrow(/next build/)
  })
})

// This store's own settings, as round 2 reads them
describe("parseStorefrontEnv for this store's own settings", () => {
  it("names every missing setting in one refusal, a blank one too", () => {
    const message = refusal({ MEDUSA_PUBLISHABLE_KEY: "" })
    for (const name of [
      "MEDUSA_BACKEND_URL",
      "MEDUSA_PUBLISHABLE_KEY",
      "REVALIDATE_SECRET",
      "NEXT_PUBLIC_SITE_URL",
      "NEXT_PUBLIC_MEDIA_URL",
    ]) {
      expect(message).toContain(`${name}: required`)
    }
  })

  it("refuses a revalidate secret shorter than 32 characters, and never prints it", () => {
    const message = refusal(developmentValues({ REVALIDATE_SECRET: "short-secret" }))
    expect(message).toContain("REVALIDATE_SECRET: at least 32 characters")
    expect(message).not.toContain("short-secret")
  })

  it("refuses a public address on plain http in production", () => {
    const media = "http://media.artisankatha.com"
    expect(refusal(productionValues({ NEXT_PUBLIC_MEDIA_URL: media }))).toContain(
      "NEXT_PUBLIC_MEDIA_URL: https on a public host in production"
    )
  })

  it("names a setting that is wrong, and never prints its value", () => {
    const key = "sk_0123456789abcdef"
    const message = refusal(developmentValues({ MEDUSA_PUBLISHABLE_KEY: key }))
    expect(message).toContain("MEDUSA_PUBLISHABLE_KEY")
    expect(message).not.toContain(key)
  })
})

// The store's own case (ADR 0135): without a site key a development store shows no security check.
describe("the security check's site key", () => {
  it("may be missing in development, and must be set in production", () => {
    const none = parseStorefrontEnv(developmentValues(), "run")
    expect(none.public.turnstileSiteKey).toBeUndefined()
    const key = "0x4AAAAAAADevelopmentSiteKey"
    expect(
      parseStorefrontEnv(developmentValues({ NEXT_PUBLIC_TURNSTILE_SITE_KEY: key }), "run").public
        .turnstileSiteKey
    ).toBe(key)
    expect(refusal(productionValues({ NEXT_PUBLIC_TURNSTILE_SITE_KEY: undefined }))).toContain(
      "NEXT_PUBLIC_TURNSTILE_SITE_KEY: required in production"
    )
  })
})
