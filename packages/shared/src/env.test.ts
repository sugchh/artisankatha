import { describe, expect, it } from "vitest"

import {
  APP_ENVS,
  appEnvViolation,
  demoCountsAsMissing,
  isGitSha,
  isPlainUrl,
  isPublicHttpsUrl,
  isTurnstileTestKey,
  runningAppEnv,
} from "./env"

describe("APP_ENVS", () => {
  it("names the three environments and no staging", () => {
    expect(APP_ENVS).toEqual(["development", "test", "production"])
  })
})

describe("isPublicHttpsUrl", () => {
  it("accepts https on a public host", () => {
    expect(isPublicHttpsUrl("https://www.artisankatha.com")).toBe(true)
    expect(isPublicHttpsUrl("https://media.artisankatha.com/store/a.webp")).toBe(true)
  })

  it("rejects plain http, local addresses and non-URLs", () => {
    expect(isPublicHttpsUrl("http://www.artisankatha.com")).toBe(false)
    expect(isPublicHttpsUrl("https://localhost:3000")).toBe(false)
    expect(isPublicHttpsUrl("https://127.0.0.1")).toBe(false)
    expect(isPublicHttpsUrl("https://[::1]:3000")).toBe(false)
    expect(isPublicHttpsUrl("https://shop.localhost")).toBe(false)
    expect(isPublicHttpsUrl("*")).toBe(false)
    expect(isPublicHttpsUrl("not a url")).toBe(false)
  })
})

// The store's own (ADR 0139): the addresses an email links to.
describe("isPlainUrl", () => {
  it("accepts an origin with a path, on any host", () => {
    expect(isPlainUrl("https://www.artisankatha.com")).toBe(true)
    expect(isPlainUrl("http://localhost:9000/app")).toBe(true)
  })

  it("refuses a user, a password, a query, a fragment, a * host and a non-URL", () => {
    for (const value of [
      "https://user@www.artisankatha.com",
      "https://user:secret@admin.artisankatha.com/app",
      "https://admin.artisankatha.com/app?from=email",
      "https://admin.artisankatha.com/app?",
      "https://www.artisankatha.com/#top",
      "https://*.artisankatha.com/app",
      "not a url",
    ]) {
      expect(isPlainUrl(value)).toBe(false)
    }
  })
})

describe("isTurnstileTestKey", () => {
  it("recognises Cloudflare's published test site keys and secrets", () => {
    for (const key of [
      "1x00000000000000000000AA",
      "2x00000000000000000000AB",
      "3x00000000000000000000FF",
      "1x00000000000000000000BB",
      "1x0000000000000000000000000000000AA",
      "2x0000000000000000000000000000000AA",
      "3x0000000000000000000000000000000AA",
    ]) {
      expect(isTurnstileTestKey(key)).toBe(true)
    }
  })

  it("leaves real keys alone", () => {
    expect(isTurnstileTestKey("0x4AAAAAAAExampleSiteKey")).toBe(false)
    expect(isTurnstileTestKey("0x4AAAAAAAExampleSecretKey")).toBe(false)
  })
})

describe("isGitSha", () => {
  it("accepts a full 40-character git SHA and nothing shorter, longer or upper-case", () => {
    expect(isGitSha("1ad7ef9c3a7819ce159f8b3281d04e1ba0dbd439")).toBe(true)
    expect(isGitSha("1ad7ef9")).toBe(false)
    expect(isGitSha("1AD7EF9C3A7819CE159F8B3281D04E1BA0DBD439")).toBe(false)
    expect(isGitSha("1ad7ef9c3a7819ce159f8b3281d04e1ba0dbd4390")).toBe(false)
  })
})

describe("appEnvViolation", () => {
  it("demands APP_ENV of a production-mode process, blank counting as unset", () => {
    expect(appEnvViolation({ NODE_ENV: "production" })).toBe(
      "APP_ENV: required when NODE_ENV=production"
    )
    expect(appEnvViolation({ APP_ENV: "", NODE_ENV: "production" })).toBe(
      "APP_ENV: required when NODE_ENV=production"
    )
  })

  it("is satisfied by an explicit APP_ENV or a non-production NODE_ENV", () => {
    expect(appEnvViolation({ APP_ENV: "production", NODE_ENV: "production" })).toBeUndefined()
    expect(appEnvViolation({ NODE_ENV: "development" })).toBeUndefined()
    expect(appEnvViolation({})).toBeUndefined()
  })
})

describe("demoCountsAsMissing", () => {
  it("counts a demo source as missing in production only, so development and test show the seed", () => {
    expect(demoCountsAsMissing("production")).toBe(true)
    expect(demoCountsAsMissing("development")).toBe(false)
    expect(demoCountsAsMissing("test")).toBe(false)
  })
})

describe("runningAppEnv", () => {
  it("runs as the APP_ENV it was given, in any mode", () => {
    expect(runningAppEnv({ APP_ENV: "production", NODE_ENV: "production" })).toBe("production")
    expect(runningAppEnv({ APP_ENV: "development", NODE_ENV: "production" })).toBe("development")
    expect(runningAppEnv({ APP_ENV: "test", NODE_ENV: "test" })).toBe("test")
  })

  it("runs as development with no APP_ENV outside production mode", () => {
    expect(runningAppEnv({})).toBe("development")
    expect(runningAppEnv({ APP_ENV: "", NODE_ENV: "development" })).toBe("development")
    expect(runningAppEnv({ NODE_ENV: "test" })).toBe("development")
  })

  it("runs as none in production mode with no APP_ENV, Medusa's prod too", () => {
    expect(runningAppEnv({ NODE_ENV: "production" })).toBeUndefined()
    expect(runningAppEnv({ APP_ENV: "", NODE_ENV: "prod" })).toBeUndefined()
    expect(runningAppEnv({ NODE_ENV: "staging" })).toBeUndefined()
  })

  it("is the rule appEnvViolation refuses by, and names the NODE_ENV it saw", () => {
    expect(appEnvViolation({ NODE_ENV: "prod" })).toBe("APP_ENV: required when NODE_ENV=prod")
    expect(appEnvViolation({ APP_ENV: "development", NODE_ENV: "prod" })).toBeUndefined()
  })
})
