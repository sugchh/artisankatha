import { readFileSync } from "node:fs"
import path from "node:path"
import { parseEnv as parseDotenv } from "node:util"

// @ts-expect-error slice 26: the business record has no launch marker yet
import { BUSINESS, BUSINESS_PLACEHOLDER_MARKER, type Business } from "@artisankatha/shared"
import { MedusaError } from "@medusajs/framework/utils"

import {
  detectPhase,
  parseBackendEnv,
  scriptArguments,
  seedRefusal,
  type EnvSource,
  type Phase,
} from "../env"

// The seam is the pure parser: a source object, a phase and the business
// record in, a frozen config or one MedusaError that lists every violation
// out. The module-level `config` is that same call on process.env,
// process.argv and the committed BUSINESS.

// The committed record holds the owner's values since ticket 51; the cases
// about the launch marker pass this one, marked as the record was before.
const marked = (field: string) => `${BUSINESS_PLACEHOLDER_MARKER}: ${field}`
const markedRecord = (): Business => ({
  ...BUSINESS,
  legal_name: marked("legal name"),
  gstin: marked("GSTIN"),
  registered_address: { ...BUSINESS.registered_address, line1: marked("registered address line") },
  grievance_officer: { ...BUSINESS.grievance_officer, email: marked("grievance officer email") },
  support: { ...BUSINESS.support, email: marked("support email") },
  shiprocket_pickup_location: marked("Shiprocket pickup location name"),
})

const exampleValues: EnvSource = parseDotenv(
  readFileSync(path.join(process.cwd(), ".env.example"), "utf8")
)

function developmentValues(overrides: EnvSource = {}): EnvSource {
  return { ...exampleValues, ...overrides }
}

function productionValues(overrides: EnvSource = {}): EnvSource {
  return {
    APP_ENV: "production",
    NODE_ENV: "production",
    DATABASE_URL: "postgres://artisankatha:ZmQ3YjIwYzQ@postgres:5432/artisankatha",
    REDIS_URL: "redis://:NjI4ZDk1NzM@redis:6379",
    JWT_SECRET: "c2f0a1d9e8b74c6f3a5e7d9b1c4f6a8e2d0b3c5f7a9e1d3b5c7f9a1e3d5b7c9f",
    COOKIE_SECRET: "9e1d3b5c7f9a1e3d5b7c9f2f0a1d9e8b74c6f3a5e7d9b1c4f6a8e2d0b3c5f7a",
    ORDER_LINK_SECRET: "5b7c9f2f0a1d9e8b74c6f3a5e7d9b1c4f6a8e2d0b3c5f7a9e1d3b5c7f9a1e3d",
    AUTH_MFA_ENCRYPTION_KEY: "e3d5b7c9f2f0a1d9e8b74c6f3a5e7d9b1c4f6a8e2d0b3c5f7a9e1d3b5c7f9a1",
    OTP_HASH_SECRET: "7a9e1d3b5c7f9a1e3d5b7c9f2f0a1d9e8b74c6f3a5e7d9b1c4f6a8e2d0b3c5f",
    REVALIDATE_SECRET: "d9e8b74c6f3a5e7d9b1c4f6a8e2d0b3c5f7a9e1d3b5c7f9a1e3d5b7c9f2f0a1",
    STOREFRONT_INTERNAL_URL: "http://storefront:3000",
    STOREFRONT_URL: "https://www.artisankatha.com",
    PUBLIC_API_URL: "https://api.artisankatha.com",
    ADMIN_URL: "https://admin.artisankatha.com",
    STORE_CORS: "https://www.artisankatha.com",
    ADMIN_CORS: "https://admin.artisankatha.com",
    AUTH_CORS: "https://admin.artisankatha.com",
    S3_ENDPOINT: "https://0123456789abcdef.r2.cloudflarestorage.com",
    S3_BUCKET: "artisankatha-media",
    S3_ACCESS_KEY_ID: "r2-access-key-id",
    S3_SECRET_ACCESS_KEY: "r2-secret-access-key",
    S3_FILE_URL: "https://media.artisankatha.com",
    S3_REGION: "auto",
    S3_PREFIX: "store",
    SHIPROCKET_EMAIL: "api@artisankatha.com",
    SHIPROCKET_PASSWORD: "shiprocket-api-user-password",
    SHIPROCKET_WEBHOOK_TOKEN: "f0a1d9e8b74c6f3a5e7d9b1c4f6a8e2d0b3c5f7a9e1d3b5c7f9a1e3d5b7c9f2c",
    SES_REGION: "ap-south-1",
    SES_SENDER_EMAIL: "orders@artisankatha.com",
    SES_ACCESS_KEY_ID: "AKIAIOSFODNN7EXAMPLE",
    SES_SECRET_ACCESS_KEY: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
    ORDER_ALERT_EMAIL: "operator@artisankatha.com",
    TURNSTILE_SECRET_KEY: "0x4AAAAAAAExampleSecretKey",
    GOOGLE_CLIENT_ID: "123456789012-production.apps.googleusercontent.com",
    GOOGLE_CLIENT_SECRET: "GOCSPX-productionClientSecret",
    SENTRY_DSN: "https://examplePublicKey@o0.ingest.sentry.io/0",
    ...overrides,
  }
}

function refusal(source: EnvSource, phase: Phase = "run", business?: Business): string {
  try {
    // @ts-expect-error slice 26: parseBackendEnv takes no business record yet
    parseBackendEnv(source, phase, business)
  } catch (error) {
    expect(error).toBeInstanceOf(MedusaError)
    expect((error as MedusaError).type).toBe(MedusaError.Types.INVALID_DATA)
    return (error as Error).message
  }
  throw new Error("expected the environment to be refused")
}

describe("detectPhase", () => {
  it("treats medusa build, the one command that only compiles, as the build phase", () => {
    expect(detectPhase(["node", "/repo/node_modules/.bin/medusa", "build"])).toBe("build")
    expect(detectPhase(["node", "/repo/node_modules/.bin/medusa", "build", "--admin-only"])).toBe(
      "build"
    )
  })

  it("treats every other medusa command, and every other process that loads the config, as a run", () => {
    for (const command of ["start", "develop", "exec", "user", "db:migrate", "db:setup"]) {
      expect(detectPhase(["node", "/repo/node_modules/.bin/medusa", command])).toBe("run")
    }
    expect(detectPhase(["node", "/repo/node_modules/jest/bin/jest.js", "--runInBand"])).toBe("run")
    expect(detectPhase([])).toBe("run")
  })
})

describe("scriptArguments", () => {
  it("returns the tokens after the double dash, which medusa exec lets through unparsed", () => {
    expect(
      scriptArguments([
        "node",
        "/repo/node_modules/.bin/medusa",
        "exec",
        "./src/scripts/setup-store.ts",
        "--",
        "--check",
      ])
    ).toEqual(["--check"])
    expect(scriptArguments(["node", "medusa", "exec", "./src/scripts/seed.ts", "--"])).toEqual([])
  })

  it("returns nothing when there is no double dash", () => {
    expect(scriptArguments(["node", "medusa", "exec", "./src/scripts/setup-store.ts"])).toEqual([])
    expect(scriptArguments([])).toEqual([])
  })
})

describe("seedRefusal", () => {
  const medusa = ["node", "/repo/node_modules/.bin/medusa"]
  // The seed, its preview and the test customer as `npm run backend:exec --
  // <script>` runs them, and as the backend image runs their compiled copies.
  const seedRuns = ["seed", "seed-preview", "create-test-customer"].flatMap((script) => [
    [...medusa, "exec", `./src/scripts/${script}.ts`, "--"],
    [...medusa, "exec", `./src/scripts/${script}.js`],
    [...medusa, "exec", `/app/src/scripts/${script}.js`, "--"],
  ])

  it("refuses the seed, its preview and the test customer with seed_refused_production for every APP_ENV but development and test", () => {
    for (const argv of seedRuns) {
      for (const appEnv of ["production", "staging", "prod", "Production", "demo"]) {
        expect(seedRefusal({ APP_ENV: appEnv }, argv)).toMatch(/^seed_refused_production: /)
      }
      expect(seedRefusal({ APP_ENV: "development" }, argv)).toBeUndefined()
      expect(seedRefusal({ APP_ENV: "test" }, argv)).toBeUndefined()
    }
  })

  it("finds the script past the CLI's own options between exec and the path, as the Medusa CLI does", () => {
    // Medusa 2.21.1's global options are booleans, which yargs accepts
    // between `exec` and the file, with a value joined by `=` or following
    // as `true` or `false`, and binds the file after them.
    for (const script of ["seed", "seed-preview"]) {
      for (const options of [["--verbose"], ["--json"], ["--json=true"], ["--verbose", "true"]]) {
        const argv = [...medusa, "exec", ...options, `./src/scripts/${script}.js`]
        expect([options, seedRefusal({ APP_ENV: "production" }, argv)]).toEqual([
          options,
          expect.stringMatching(new RegExp(`^seed_refused_production: ${script} runs only`)),
        ])
        expect(seedRefusal({ APP_ENV: "test" }, argv)).toBeUndefined()
      }
      const both = [
        ...medusa,
        "exec",
        "--json",
        "false",
        "--verbose",
        `/app/src/scripts/${script}.js`,
      ]
      expect(seedRefusal({ APP_ENV: "production" }, both)).toMatch(/^seed_refused_production: /)
    }
    // The store's own: the CLI's yargs also takes the file from a `--file` option, either form.
    for (const named of [
      ["--file=./src/scripts/seed.ts"],
      ["--file", "/app/src/scripts/seed.js"],
    ]) {
      expect(seedRefusal({ APP_ENV: "production" }, [...medusa, "exec", ...named])).toMatch(
        /^seed_refused_production: seed runs only/
      )
    }
    // After `--` the CLI binds no file at all, so nothing runs to refuse.
    expect(
      seedRefusal({ APP_ENV: "production" }, [...medusa, "exec", "--", "./src/scripts/seed.js"])
    ).toBeUndefined()
  })

  it("reads an unset APP_ENV as the env module does: development, but refused in a production-mode container", () => {
    const [argv] = seedRuns
    expect(seedRefusal({}, argv)).toBeUndefined()
    expect(seedRefusal({ APP_ENV: "" }, argv)).toBeUndefined()
    expect(seedRefusal({ NODE_ENV: "production" }, argv)).toMatch(/^seed_refused_production: /)
    expect(seedRefusal({ APP_ENV: "", NODE_ENV: "production" }, argv)).toMatch(
      /^seed_refused_production: /
    )
  })

  it("leaves every other script and command alone", () => {
    for (const argv of [
      [...medusa, "exec", "./src/scripts/setup-store.ts", "--", "--check"],
      [...medusa, "exec", "./src/scripts/seedling.ts"],
      [...medusa, "exec", "./src/scripts/seed-previewer.ts"],
      [...medusa, "start"],
      [...medusa, "develop"],
      [...medusa, "db:migrate"],
      ["node", "/repo/node_modules/jest/bin/jest.js", "seed"],
    ]) {
      expect(seedRefusal({ APP_ENV: "production" }, argv)).toBeUndefined()
    }
  })

  it("refuses at load, before the environment is validated, so a production refusal cannot be an env error", () => {
    const saved = { argv: process.argv, env: { ...process.env } }
    try {
      // A production environment with nothing else set: validation alone
      // would refuse it too, for want of every runtime value.
      for (const script of ["seed", "seed-preview"]) {
        process.argv = [...medusa, "exec", `./src/scripts/${script}.ts`, "--"]
        for (const name of Object.keys(process.env)) delete process.env[name]
        process.env.APP_ENV = "production"
        jest.isolateModules(() => {
          expect(() => require("../env")).toThrow(/^seed_refused_production: /)
        })
        process.env.APP_ENV = "development"
        jest.isolateModules(() => {
          expect(() => require("../env")).not.toThrow()
        })
      }
    } finally {
      process.argv = saved.argv
      for (const name of Object.keys(process.env)) delete process.env[name]
      Object.assign(process.env, saved.env)
    }
  })
})

describe("parseBackendEnv in the build phase", () => {
  it("needs no value at all, so medusa build runs without secrets", () => {
    expect(parseBackendEnv({}, "build")).toEqual({ phase: "build", appEnv: "development" })
  })

  it("does not demand APP_ENV of a production-mode build", () => {
    expect(parseBackendEnv({ NODE_ENV: "production" }, "build").phase).toBe("build")
  })

  it("still rejects a value of the wrong shape", () => {
    expect(refusal({ DATABASE_URL: "not a url" }, "build")).toContain("DATABASE_URL")
    expect(refusal({ APP_ENV: "staging" }, "build")).toContain("APP_ENV")
    expect(refusal({ PORT: "nine thousand" }, "build")).toContain("PORT")
    expect(refusal({ LOG_LEVEL: "loud" }, "build")).toContain("LOG_LEVEL")
  })

  it("returns a frozen config", () => {
    expect(Object.isFrozen(parseBackendEnv({}, "build"))).toBe(true)
  })
})

describe("parseBackendEnv in the run phase, development", () => {
  it.skip("slice 79: accepts the values of .env.example, so a fresh clone boots", () => {
    const config = parseBackendEnv(developmentValues(), "run")

    expect(config.phase).toBe("run")
    if (config.phase !== "run") return
    expect(config.appEnv).toBe("development")
    expect(config.databaseUrl).toBe(exampleValues.DATABASE_URL)
    expect(config.redisUrl).toBe(exampleValues.REDIS_URL)
    // @ts-expect-error slice 76: the config has no MFA key yet
    expect(config.authMfaEncryptionKey).toBe(exampleValues.AUTH_MFA_ENCRYPTION_KEY)
    expect(config.otpHashSecret).toBe(exampleValues.OTP_HASH_SECRET)
    expect(config.storeCors).toBe(exampleValues.STORE_CORS)
    expect(config.storefrontInternalUrl).toBe(exampleValues.STOREFRONT_INTERNAL_URL)
    expect(config.s3).toBeUndefined()
    expect(config.razorpay).toMatchObject({
      keyId: exampleValues.RAZORPAY_KEY_ID,
      apiBaseUrl: exampleValues.RAZORPAY_API_BASE_URL,
    })
    expect(config.shiprocket).toMatchObject({ apiBaseUrl: exampleValues.SHIPROCKET_API_BASE_URL })
    // ADR 0127: no mock stands in for SES, and .env.example holds no SES key.
    expect(config.email).toBeUndefined()
    expect(config.google).toEqual({
      clientId: exampleValues.GOOGLE_CLIENT_ID,
      clientSecret: exampleValues.GOOGLE_CLIENT_SECRET,
    })
    // @ts-expect-error slice 79: the config has no Sentry DSN yet
    expect(config.sentryDsn).toBeUndefined()
    expect(Object.isFrozen(config)).toBe(true)
  })

  it.skip("slice 82: lists every missing runtime value in one refusal", () => {
    const message = refusal({})

    for (const name of [
      "DATABASE_URL",
      "REDIS_URL",
      "JWT_SECRET",
      "COOKIE_SECRET",
      "ORDER_LINK_SECRET",
      "AUTH_MFA_ENCRYPTION_KEY",
      "OTP_HASH_SECRET",
      "STOREFRONT_INTERNAL_URL",
      "STOREFRONT_URL",
      "PUBLIC_API_URL",
      "ADMIN_URL",
      "STORE_CORS",
      "ADMIN_CORS",
      "AUTH_CORS",
      "TURNSTILE_SECRET_KEY",
      "GOOGLE_CLIENT_ID",
      "GOOGLE_CLIENT_SECRET",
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

  it.skip("slice 76: rejects a weak signing secret", () => {
    expect(refusal(developmentValues({ JWT_SECRET: "short" }))).toContain("JWT_SECRET")
    expect(
      refusal(developmentValues({ COOKIE_SECRET: "supersecret-supersecret-supersecret-long" }))
    ).toContain("COOKIE_SECRET")
    expect(refusal(developmentValues({ ORDER_LINK_SECRET: "changeme".repeat(6) }))).toContain(
      "ORDER_LINK_SECRET"
    )
    expect(refusal(developmentValues({ AUTH_MFA_ENCRYPTION_KEY: "too-short" }))).toContain(
      "AUTH_MFA_ENCRYPTION_KEY"
    )
    expect(refusal(developmentValues({ OTP_HASH_SECRET: "too-short" }))).toContain(
      "OTP_HASH_SECRET"
    )
  })

  it("rejects a placeholder in a third party's secret too", () => {
    expect(refusal(developmentValues({ RAZORPAY_KEY_SECRET: "your_razorpay_secret" }))).toContain(
      "RAZORPAY_KEY_SECRET"
    )
    expect(
      refusal(developmentValues({ SHIPROCKET_WEBHOOK_TOKEN: "replace_me_with_the_token" }))
    ).toContain("SHIPROCKET_WEBHOOK_TOKEN")
  })

  it.skip("slice 60: rejects a half-filled credential group and names the missing members", () => {
    const s3 = refusal(developmentValues({ S3_ENDPOINT: "https://r2.example", S3_BUCKET: "media" }))
    expect(s3).toContain("S3_ACCESS_KEY_ID")
    expect(s3).toContain("S3_PREFIX")

    expect(refusal(developmentValues({ RAZORPAY_WEBHOOK_SECRET: undefined }))).toContain(
      "RAZORPAY_WEBHOOK_SECRET"
    )
    expect(refusal(developmentValues({ SHIPROCKET_PASSWORD: undefined }))).toContain(
      "SHIPROCKET_PASSWORD"
    )
    expect(refusal(developmentValues({ SES_REGION: "ap-south-1" }))).toContain("SES_SENDER_EMAIL")
  })

  it("treats a blank value as unset", () => {
    const config = parseBackendEnv(
      developmentValues({ S3_ENDPOINT: "", S3_BUCKET: "", SENTRY_DSN: "" }),
      "run"
    )
    expect(config.phase === "run" && config.s3).toBeUndefined()
  })

  // The store's own: R2's seven values, all or none, and never in a test run (ADR 0115).
  it("takes the R2 group whole, and refuses part of it", () => {
    const r2 = {
      S3_ENDPOINT: "https://0123456789abcdef.r2.cloudflarestorage.com",
      S3_BUCKET: "artisankatha-dev-media",
      S3_ACCESS_KEY_ID: "r2-access-key-id",
      S3_SECRET_ACCESS_KEY: "r2-secret-access-key",
      S3_FILE_URL: "https://pub-0123456789abcdef.r2.dev",
      S3_REGION: "auto",
      S3_PREFIX: "photos",
    }
    const config = parseBackendEnv(developmentValues(r2), "run")
    expect(config.phase === "run" && config.s3).toEqual({
      endpoint: r2.S3_ENDPOINT,
      bucket: r2.S3_BUCKET,
      accessKeyId: r2.S3_ACCESS_KEY_ID,
      secretAccessKey: r2.S3_SECRET_ACCESS_KEY,
      fileUrl: r2.S3_FILE_URL,
      region: r2.S3_REGION,
      prefix: r2.S3_PREFIX,
    })
    expect(refusal(developmentValues({ ...r2, S3_PREFIX: undefined }))).toContain("S3_PREFIX")
    expect(refusal(developmentValues({ ...r2, S3_FILE_URL: "pub-example" }))).toContain(
      "S3_FILE_URL"
    )
  })

  it("keeps photographs local with FILE_STORAGE=local, whatever .env holds", () => {
    const config = parseBackendEnv(
      developmentValues({
        FILE_STORAGE: "local",
        S3_ENDPOINT: "https://0123456789abcdef.r2.cloudflarestorage.com",
        S3_BUCKET: "artisankatha-dev-media",
        S3_ACCESS_KEY_ID: "r2-access-key-id",
        S3_SECRET_ACCESS_KEY: "r2-secret-access-key",
        S3_FILE_URL: "https://pub-0123456789abcdef.r2.dev",
        S3_REGION: "auto",
        S3_PREFIX: "photos",
      }),
      "run"
    )
    expect(config.phase === "run" && config.s3).toBeUndefined()
  })

  // ADR 0127: no mock stands in for SES, so the group is all four or none, and the fake's address
  // travels with it.
  it("requires the whole SES group once any of it is set, and then carries it", () => {
    expect(refusal(developmentValues({ SES_ACCESS_KEY_ID: "AKIAIOSFODNN7EXAMPLE" }))).toContain(
      "SES_REGION"
    )

    const config = parseBackendEnv(
      developmentValues({
        SES_REGION: "ap-south-1",
        SES_SENDER_EMAIL: "orders@example.com",
        SES_ACCESS_KEY_ID: "AKIAIOSFODNN7EXAMPLE",
        SES_SECRET_ACCESS_KEY: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
      }),
      "run"
    )
    expect(config.phase === "run" && config.email).toEqual({
      region: "ap-south-1",
      senderEmail: "orders@example.com",
      accessKeyId: "AKIAIOSFODNN7EXAMPLE",
      secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
      apiBaseUrl: undefined,
    })
  })

  it("rejects a sender address that is not one plain address", () => {
    expect(
      refusal(
        developmentValues({
          SES_REGION: "ap-south-1",
          SES_SENDER_EMAIL: "orders@example.com\r\nBcc: x@example.com",
          SES_ACCESS_KEY_ID: "AKIAIOSFODNN7EXAMPLE",
          SES_SECRET_ACCESS_KEY: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
        })
      )
    ).toContain("SES_SENDER_EMAIL")
  })

  it("rejects a live Razorpay key outside production", () => {
    expect(refusal(developmentValues({ RAZORPAY_KEY_ID: "rzp_live_A1b2C3d4E5f6G7" }))).toContain(
      "rzp_test_"
    )
  })

  it.skip("slice 79: carries the image's git SHA as the release Sentry reports, and none outside an image", () => {
    const sha = "1ad7ef9c3a7819ce159f8b3281d04e1ba0dbd439"
    const inImage = parseBackendEnv(developmentValues({ GIT_SHA: sha }), "run")
    const outside = parseBackendEnv(developmentValues(), "run")

    // @ts-expect-error slice 79: the config has no release yet
    expect(inImage.phase === "run" && inImage.release).toBe(sha)
    // @ts-expect-error slice 79: the config has no release yet
    expect(outside.phase === "run" && outside.release).toBeUndefined()
    expect(refusal(developmentValues({ GIT_SHA: "1ad7ef9" }))).toContain("GIT_SHA")
  })
})

describe("parseBackendEnv in the run phase, production", () => {
  // The store's own (ADR 0115).
  it("keeps every photograph in R2 in production, on the store's own domain", () => {
    expect(refusal(productionValues({ S3_FILE_URL: "https://pub-0123.r2.dev" }))).toContain(
      "S3_FILE_URL: the store's own domain in production, not r2.dev"
    )
    expect(refusal(productionValues({ S3_FILE_URL: "http://media.artisankatha.com" }))).toContain(
      "S3_FILE_URL: https on a public host in production"
    )
    expect(refusal(productionValues({ FILE_STORAGE: "local" }))).toContain("FILE_STORAGE")
    const none = Object.fromEntries(
      [
        "ENDPOINT",
        "BUCKET",
        "ACCESS_KEY_ID",
        "SECRET_ACCESS_KEY",
        "FILE_URL",
        "REGION",
        "PREFIX",
      ].map((name) => [`S3_${name}`, undefined])
    )
    expect(refusal(productionValues(none))).toContain("required in production")
  })

  it.skip("slice 79: accepts a complete production environment", () => {
    const config = parseBackendEnv(productionValues(), "run")

    expect(config.phase).toBe("run")
    if (config.phase !== "run") return
    expect(config.appEnv).toBe("production")
    expect(config.s3).toEqual({
      endpoint: "https://0123456789abcdef.r2.cloudflarestorage.com",
      bucket: "artisankatha-media",
      accessKeyId: "r2-access-key-id",
      secretAccessKey: "r2-secret-access-key",
      fileUrl: "https://media.artisankatha.com",
      region: "auto",
      prefix: "store",
    })
    expect(config.razorpay).toBeUndefined()
    expect(config.shiprocket).toEqual({
      email: "api@artisankatha.com",
      password: "shiprocket-api-user-password",
      webhookToken: "f0a1d9e8b74c6f3a5e7d9b1c4f6a8e2d0b3c5f7a9e1d3b5c7f9a1e3d5b7c9f2c",
    })
    // ADR 0127: no mock stands in for SES, so production carries the group itself.
    expect(config.email).toMatchObject({ region: "ap-south-1", apiBaseUrl: undefined })
    // @ts-expect-error slice 79: the config has no Sentry DSN yet
    expect(config.sentryDsn).toBe("https://examplePublicKey@o0.ingest.sentry.io/0")
  })

  it.skip("slice 76: rejects the development values of .env.example wholesale", () => {
    const message = refusal(developmentValues({ APP_ENV: "production", NODE_ENV: "production" }))

    expect(message).toContain("JWT_SECRET")
    expect(message).toContain("AUTH_MFA_ENCRYPTION_KEY")
    expect(message).toContain("STOREFRONT_URL")
    // ADR 0127: .env.example holds no SES key and no mock, so production misses the group.
    expect(message).toContain("SES_SENDER_EMAIL")
    expect(message).toContain("RAZORPAY_API_BASE_URL")
    expect(message).toContain("TURNSTILE_SECRET_KEY")
    // The Google fake's client never signs a customer in to the live store (04 F.9).
    expect(message).toContain("GOOGLE_CLIENT_ID")
    expect(message).toContain("GOOGLE_CLIENT_SECRET")
  })

  it("rejects HTTP, localhost and wildcard public URLs and origins", () => {
    expect(refusal(productionValues({ STOREFRONT_URL: "http://www.artisankatha.com" }))).toContain(
      "STOREFRONT_URL"
    )
    expect(refusal(productionValues({ ADMIN_URL: "https://127.0.0.1" }))).toContain("ADMIN_URL")
    expect(refusal(productionValues({ ADMIN_URL: "https://*.artisankatha.com/app" }))).toContain(
      "ADMIN_URL"
    )
    expect(
      refusal(productionValues({ STOREFRONT_URL: "https://u:p@www.artisankatha.com" }))
    ).toContain("STOREFRONT_URL")
    expect(
      refusal(
        productionValues({ STORE_CORS: "https://www.artisankatha.com,http://localhost:3000" })
      )
    ).toContain("STORE_CORS")
    expect(refusal(productionValues({ ADMIN_CORS: "*" }))).toContain("ADMIN_CORS")
    expect(refusal(productionValues({ S3_FILE_URL: "http://media.artisankatha.com" }))).toContain(
      "S3_FILE_URL"
    )
  })

  // The old case's line for the public API's address, which the production Compose file brings.
  it.skip("slice 82: rejects a public API URL on localhost", () => {
    expect(refusal(productionValues({ PUBLIC_API_URL: "https://localhost:9000" }))).toContain(
      "PUBLIC_API_URL"
    )
  })

  it("keeps the private network URLs on plain HTTP", () => {
    const config = parseBackendEnv(
      productionValues({ STOREFRONT_INTERNAL_URL: "http://storefront:3000" }),
      "run"
    )
    expect(config.phase === "run" && config.storefrontInternalUrl).toBe("http://storefront:3000")
  })

  it("rejects a Razorpay test key and accepts a live group", () => {
    const testKeys = {
      RAZORPAY_KEY_ID: "rzp_test_A1b2C3d4E5f6G7",
      RAZORPAY_KEY_SECRET: "razorpay-key-secret",
      RAZORPAY_WEBHOOK_SECRET: "razorpay-webhook-secret",
    }
    expect(refusal(productionValues(testKeys))).toContain("rzp_live_")

    const config = parseBackendEnv(
      productionValues({ ...testKeys, RAZORPAY_KEY_ID: "rzp_live_A1b2C3d4E5f6G7" }),
      "run"
    )
    expect(config.phase === "run" && config.razorpay).toEqual({
      keyId: "rzp_live_A1b2C3d4E5f6G7",
      keySecret: "razorpay-key-secret",
      webhookSecret: "razorpay-webhook-secret",
    })
  })

  // ADR 0127: the fake SES takes the place of the email mock and Mailpit.
  it("rejects the fake-service URLs", () => {
    for (const [name, value] of [
      ["RAZORPAY_API_BASE_URL", "http://fakes:4010/razorpay"],
      ["SHIPROCKET_API_BASE_URL", "http://fakes:4010/shiprocket"],
      ["SES_API_BASE_URL", "http://fakes:4010/ses"],
    ]) {
      expect(refusal(productionValues({ [name]: value }))).toContain(name)
    }
  })

  it.skip("slice 79: requires the media, courier and email groups and the error reporting DSN", () => {
    expect(refusal(productionValues({ S3_ENDPOINT: undefined }))).toContain("S3_ENDPOINT")
    expect(refusal(productionValues({ SHIPROCKET_EMAIL: undefined }))).toContain("SHIPROCKET_EMAIL")
    expect(refusal(productionValues({ SES_ACCESS_KEY_ID: undefined }))).toContain(
      "SES_ACCESS_KEY_ID"
    )
    expect(refusal(productionValues({ SENTRY_DSN: undefined }))).toContain("SENTRY_DSN")
  })

  it("rejects Cloudflare's test Turnstile secret", () => {
    expect(
      refusal(productionValues({ TURNSTILE_SECRET_KEY: "1x0000000000000000000000000000000AA" }))
    ).toContain("TURNSTILE_SECRET_KEY")
  })

  it("rejects any value marked not for production", () => {
    expect(
      refusal(
        productionValues({ TURNSTILE_SECRET_KEY: "turnstile-secret-not-for-production-0123456789" })
      )
    ).toContain("TURNSTILE_SECRET_KEY")
  })
})

describe("the business record (ADR-53)", () => {
  it.skip("slice 26: refuses a production boot while any value still reads REPLACE BEFORE LAUNCH, naming each field", () => {
    const message = refusal(productionValues(), "run", markedRecord())

    expect(message).toContain(BUSINESS_PLACEHOLDER_MARKER)
    for (const field of [
      "legal_name",
      "gstin",
      "registered_address.line1",
      "grievance_officer.email",
      "support.email",
      "shiprocket_pickup_location",
    ]) {
      expect(message).toContain(`business record ${field}:`)
    }
    expect(message).toContain("packages/shared/src/business.ts")
    expect(message).not.toContain("trade_name")
    expect(message).not.toContain("shipping")
  })

  it.skip("slice 26: boots production on the committed record, which carries no marker", () => {
    expect(parseBackendEnv(productionValues(), "run").phase).toBe("run")
  })

  it.skip("slice 26: boots development and test on a marked record", () => {
    // @ts-expect-error slice 26: parseBackendEnv takes no business record yet
    expect(parseBackendEnv(developmentValues(), "run", markedRecord()).phase).toBe("run")
    expect(
      // @ts-expect-error slice 26: parseBackendEnv takes no business record yet
      parseBackendEnv(developmentValues({ APP_ENV: "test" }), "run", markedRecord()).phase
    ).toBe("run")
  })
})

// This store's own cases: the rules the backend has today, whose old cases wait for a slice.
describe("the backend's settings today", () => {
  it("lists each of the thirteen missing values in one refusal", () => {
    const message = refusal({})
    expect(message.match(/: required$/gm)).toHaveLength(13)
    expect(message).toContain("- DATABASE_URL: required")
  })

  it("checks everything when build is only a script's argument", () => {
    expect(detectPhase(["node", "medusa", "exec", "setup-store.ts", "build"])).toBe("run")
  })

  it("refuses a short secret, and a placeholder in any secret", () => {
    expect(refusal(developmentValues({ JWT_SECRET: "short" }))).toContain("JWT_SECRET: at least")
    expect(refusal(developmentValues({ REVALIDATE_SECRET: "short" }))).toContain(
      "REVALIDATE_SECRET: at least"
    )
    expect(refusal(developmentValues({ OTP_HASH_SECRET: "too-short" }))).toContain(
      "OTP_HASH_SECRET: at least"
    )
    expect(refusal(developmentValues({ COOKIE_SECRET: "changeme".repeat(6) }))).toContain(
      "COOKIE_SECRET: a placeholder"
    )
  })

  it("signs the order link under a secret of the store's own: required, 32 characters or more, and no placeholder (ADR 0145)", () => {
    const config = parseBackendEnv(developmentValues(), "run")

    expect(config.phase === "run" && config.orderLinkSecret).toBe(exampleValues.ORDER_LINK_SECRET)
    expect(refusal(developmentValues({ ORDER_LINK_SECRET: undefined }))).toContain(
      "- ORDER_LINK_SECRET: required"
    )
    expect(refusal(developmentValues({ ORDER_LINK_SECRET: "a".repeat(31) }))).toContain(
      "ORDER_LINK_SECRET: at least 32 characters"
    )
    expect(
      parseBackendEnv(developmentValues({ ORDER_LINK_SECRET: "a".repeat(32) }), "run")
    ).toMatchObject({
      orderLinkSecret: "a".repeat(32),
    })
    expect(refusal(developmentValues({ ORDER_LINK_SECRET: "changeme".repeat(6) }))).toContain(
      "ORDER_LINK_SECRET: a placeholder"
    )
    // .env.example's value is a development one, which production refuses.
    expect(refusal(developmentValues({ APP_ENV: "production", NODE_ENV: "production" }))).toContain(
      "ORDER_LINK_SECRET: marked not-for-production"
    )
  })

  it("takes Razorpay's key, its secret and the webhook's secret, all three or none", () => {
    const keys = {
      RAZORPAY_KEY_ID: "rzp_test_A1b2C3d4E5f6G7",
      RAZORPAY_KEY_SECRET: "a-key-secret",
      RAZORPAY_WEBHOOK_SECRET: "a-webhook-secret",
    }
    const config = parseBackendEnv(developmentValues(keys), "run")

    expect(config.phase === "run" && config.razorpay).toEqual({
      keyId: keys.RAZORPAY_KEY_ID,
      keySecret: keys.RAZORPAY_KEY_SECRET,
      webhookSecret: keys.RAZORPAY_WEBHOOK_SECRET,
    })
    expect(Object.isFrozen(config)).toBe(true)
    const { RAZORPAY_WEBHOOK_SECRET: _webhook, ...keysAlone } = keys
    for (const part of [{ RAZORPAY_KEY_SECRET: "a-key-secret" }, keysAlone]) {
      expect(refusal(developmentValues(part))).toContain("all three or none")
    }
    expect(
      refusal(developmentValues({ ...keys, RAZORPAY_WEBHOOK_SECRET: "your_secret" }))
    ).toContain("RAZORPAY_WEBHOOK_SECRET: a placeholder")
  })

  it("sends Razorpay's calls to the tests' fake outside production, and refuses the fake in production mode", () => {
    const keys = {
      RAZORPAY_KEY_ID: "rzp_test_A1b2C3d4E5f6G7",
      RAZORPAY_KEY_SECRET: "a-key-secret",
      RAZORPAY_WEBHOOK_SECRET: "a-webhook-secret",
    }
    const fake = { RAZORPAY_API_BASE_URL: "http://127.0.0.1:4010/razorpay" }

    const config = parseBackendEnv(developmentValues({ ...keys, ...fake }), "run")
    expect(config.phase === "run" && config.razorpay?.apiBaseUrl).toBe(fake.RAZORPAY_API_BASE_URL)
    expect(refusal(productionValues(fake))).toContain(
      "RAZORPAY_API_BASE_URL: the tests' fake, never in production"
    )
    expect(refusal(developmentValues({ ...keys, ...fake, NODE_ENV: "production" }))).toContain(
      "RAZORPAY_API_BASE_URL: the tests' fake, never in production"
    )
  })

  it("takes Shiprocket's API user, its email and its password, and the webhook's token, all three or none", () => {
    const user = {
      SHIPROCKET_EMAIL: "api-user@example.com",
      SHIPROCKET_PASSWORD: "a-password",
      SHIPROCKET_WEBHOOK_TOKEN: "9f2c4e7a1b3d5f8e0a6c2d4b7e9f1a3c",
    }
    const config = parseBackendEnv(developmentValues(user), "run")

    expect(config.phase === "run" && config.shiprocket).toEqual({
      email: user.SHIPROCKET_EMAIL,
      password: user.SHIPROCKET_PASSWORD,
      webhookToken: user.SHIPROCKET_WEBHOOK_TOKEN,
    })
    const { SHIPROCKET_WEBHOOK_TOKEN: _token, ...userAlone } = user
    for (const part of [
      { SHIPROCKET_EMAIL: user.SHIPROCKET_EMAIL },
      { SHIPROCKET_WEBHOOK_TOKEN: "x" },
      userAlone,
    ]) {
      expect(refusal(developmentValues(part))).toContain("all three or none")
    }
    expect(refusal(developmentValues(userAlone))).toContain("missing SHIPROCKET_WEBHOOK_TOKEN")
    expect(refusal(developmentValues({ ...user, SHIPROCKET_EMAIL: "api-user" }))).toContain(
      "SHIPROCKET_EMAIL"
    )
    expect(refusal(developmentValues({ ...user, SHIPROCKET_PASSWORD: "your_password" }))).toContain(
      "SHIPROCKET_PASSWORD: a placeholder"
    )
    expect(
      refusal(developmentValues({ ...user, SHIPROCKET_WEBHOOK_TOKEN: "generate_a_token" }))
    ).toContain("SHIPROCKET_WEBHOOK_TOKEN: a placeholder")
  })

  it("holds the webhook's token to 32 characters, as the store's own secrets, and asks for none without Shiprocket", () => {
    const user = { SHIPROCKET_EMAIL: "api-user@example.com", SHIPROCKET_PASSWORD: "a-password" }
    const token = (length: number) => ({ ...user, SHIPROCKET_WEBHOOK_TOKEN: "a".repeat(length) })

    expect(refusal(developmentValues(token(31)))).toContain(
      "SHIPROCKET_WEBHOOK_TOKEN: at least 32 characters"
    )
    const config = parseBackendEnv(developmentValues(token(32)), "run")
    expect(config.phase === "run" && config.shiprocket?.webhookToken).toBe("a".repeat(32))
    const without = parseBackendEnv(developmentValues(), "run")
    expect(without.phase === "run" && without.shiprocket).toBeUndefined()
  })

  it("sends Shiprocket's calls to the tests' fake outside production, and refuses the fake in production mode", () => {
    const user = {
      SHIPROCKET_EMAIL: "api-user@example.com",
      SHIPROCKET_PASSWORD: "a-password",
      SHIPROCKET_WEBHOOK_TOKEN: "9f2c4e7a1b3d5f8e0a6c2d4b7e9f1a3c",
    }
    const fake = { SHIPROCKET_API_BASE_URL: "http://127.0.0.1:4010/shiprocket" }

    const config = parseBackendEnv(developmentValues({ ...user, ...fake }), "run")
    expect(config.phase === "run" && config.shiprocket?.apiBaseUrl).toBe(
      fake.SHIPROCKET_API_BASE_URL
    )
    expect(refusal(productionValues(fake))).toContain(
      "SHIPROCKET_API_BASE_URL: the tests' fake, never in production"
    )
    expect(refusal(developmentValues({ ...user, ...fake, NODE_ENV: "production" }))).toContain(
      "SHIPROCKET_API_BASE_URL: the tests' fake, never in production"
    )
  })

  it("sends SES's calls to the tests' fake outside production, and keeps an email's links on https in production", () => {
    const ses = {
      SES_REGION: "ap-south-1",
      SES_SENDER_EMAIL: "orders@example.com",
      SES_ACCESS_KEY_ID: "AKIAIOSFODNN7EXAMPLE",
      SES_SECRET_ACCESS_KEY: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
      SES_API_BASE_URL: "http://127.0.0.1:4010/ses",
    }

    const config = parseBackendEnv(developmentValues(ses), "run")
    expect(config.phase === "run" && config.email?.apiBaseUrl).toBe(ses.SES_API_BASE_URL)
    expect(config.phase === "run" && config.storefrontUrl).toBe("http://localhost:3000")
    expect(refusal(developmentValues({ ...ses, SES_REGION: "Mumbai" }))).toContain("SES_REGION")
    expect(
      refusal(developmentValues({ ...ses, SES_SECRET_ACCESS_KEY: "your_secret_key" }))
    ).toContain("SES_SECRET_ACCESS_KEY: a placeholder")
    expect(refusal(productionValues({ SES_REGION: undefined }))).toContain("all four or none")
    expect(refusal(productionValues({ STOREFRONT_URL: "http://localhost:3000" }))).toContain(
      "STOREFRONT_URL: https on a public host in production"
    )
  })

  it("takes Google's client id and its secret, both or none, and needs both in production", () => {
    const client = {
      GOOGLE_CLIENT_ID: "123456789012-abc.apps.googleusercontent.com",
      GOOGLE_CLIENT_SECRET: "GOCSPX-aClientSecret",
    }

    const config = parseBackendEnv(developmentValues(client), "run")
    expect(config.phase === "run" && config.google).toEqual({
      clientId: client.GOOGLE_CLIENT_ID,
      clientSecret: client.GOOGLE_CLIENT_SECRET,
    })
    const none = parseBackendEnv(developmentValues(), "run")
    expect(none.phase === "run" && none.google).toBeUndefined()
    for (const part of [
      { GOOGLE_CLIENT_ID: client.GOOGLE_CLIENT_ID },
      { GOOGLE_CLIENT_SECRET: client.GOOGLE_CLIENT_SECRET },
    ]) {
      expect(refusal(developmentValues(part))).toContain("both or none")
    }
    expect(refusal(developmentValues({ ...client, GOOGLE_CLIENT_ID: "my-client" }))).toContain(
      "GOOGLE_CLIENT_ID"
    )
    expect(
      refusal(developmentValues({ ...client, GOOGLE_CLIENT_SECRET: "your_client_secret" }))
    ).toContain("GOOGLE_CLIENT_SECRET: a placeholder")
    expect(
      refusal(productionValues({ GOOGLE_CLIENT_ID: undefined, GOOGLE_CLIENT_SECRET: undefined }))
    ).toContain("GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET: required in production")
  })

  it("runs without the security check until its secret is set, and needs a widget's own secret in production (ADR 0135)", () => {
    const none = parseBackendEnv(developmentValues(), "run")
    expect(none.phase === "run" && none.turnstile).toBeUndefined()

    const config = parseBackendEnv(
      developmentValues({ TURNSTILE_SECRET_KEY: "0x4AAAAAAADevelopmentSecret" }),
      "run"
    )
    expect(config.phase === "run" && config.turnstile).toEqual({
      secretKey: "0x4AAAAAAADevelopmentSecret",
      apiBaseUrl: undefined,
    })
    // Cloudflare's test secret runs on a developer's machine and in the tests, never in production,
    // nor in production mode whatever APP_ENV says: it passes any token, as a fake would.
    const test = { TURNSTILE_SECRET_KEY: "1x0000000000000000000000000000000AA" }
    expect(parseBackendEnv(developmentValues(test), "run").phase).toBe("run")
    expect(refusal(developmentValues({ ...test, NODE_ENV: "production" }))).toContain(
      "TURNSTILE_SECRET_KEY: a Cloudflare test key in production"
    )
    expect(refusal(productionValues({ TURNSTILE_SECRET_KEY: undefined }))).toContain(
      "TURNSTILE_SECRET_KEY: required in production"
    )
    expect(refusal(developmentValues({ TURNSTILE_SECRET_KEY: "your_turnstile_secret" }))).toContain(
      "TURNSTILE_SECRET_KEY: a placeholder"
    )
    expect(
      refusal(productionValues({ TURNSTILE_API_BASE_URL: "http://127.0.0.1:4010/cloudflare" }))
    ).toContain("TURNSTILE_API_BASE_URL: the tests' fake, never in production")
  })

  it("sends the new-order alert to an inbox of its own, which production needs, and links it to Admin (ADR 0139)", () => {
    const none = parseBackendEnv(developmentValues(), "run")
    expect(none.phase === "run" && none.orderAlertEmail).toBeUndefined()
    expect(none.phase === "run" && none.adminUrl).toBe("http://localhost:9000/app")

    const config = parseBackendEnv(
      developmentValues({ ORDER_ALERT_EMAIL: "operator@example.com" }),
      "run"
    )
    expect(config.phase === "run" && config.orderAlertEmail).toBe("operator@example.com")
    for (const address of ["operator", "operator@example.com\nBcc: someone@example.com"]) {
      expect(refusal(developmentValues({ ORDER_ALERT_EMAIL: address }))).toContain(
        "ORDER_ALERT_EMAIL"
      )
    }
    expect(refusal(productionValues({ ORDER_ALERT_EMAIL: undefined }))).toContain(
      "ORDER_ALERT_EMAIL: required in production"
    )
    expect(refusal(developmentValues({ ADMIN_URL: "localhost:9000/app" }))).toContain("ADMIN_URL")
  })

  it("refuses a user, a password, a query, a fragment or a * host in an address an email links to, in every APP_ENV (ADR 0139)", () => {
    for (const [name, value] of [
      ["STOREFRONT_URL", "http://user:secret@localhost:3000"],
      ["STOREFRONT_URL", "http://localhost:3000/#top"],
      ["ADMIN_URL", "http://localhost:9000/app?from=email"],
      ["ADMIN_URL", "http://*.localhost:9000/app"],
    ] as const) {
      expect(refusal(developmentValues({ [name]: value }))).toContain(
        `${name}: a plain address: no user, password, query, fragment or *`
      )
      expect(refusal(developmentValues({ [name]: value }), "build")).toContain(name)
    }
  })

  it("refuses .env.example's values in production, and starts on production's own", () => {
    const message = refusal(developmentValues({ APP_ENV: "production", NODE_ENV: "production" }))

    expect(message).toContain("STORE_CORS: https origins on public hosts in production")
    expect(message).toContain("JWT_SECRET: marked not-for-production")
    expect(message).toContain("REVALIDATE_SECRET: marked not-for-production")
    expect(message).toContain("OTP_HASH_SECRET: marked not-for-production")
    expect(parseBackendEnv(productionValues(), "run").phase).toBe("run")
  })

  it("refuses a marked value in production mode, whatever APP_ENV says", () => {
    const message = refusal(developmentValues({ APP_ENV: "development", NODE_ENV: "production" }))

    expect(message).toContain("JWT_SECRET: marked not-for-production")
    expect(message).toContain("COOKIE_SECRET: marked not-for-production")
    expect(message).not.toContain("STORE_CORS")
  })
})
