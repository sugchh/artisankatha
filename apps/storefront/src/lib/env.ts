import {
  APP_ENVS,
  appEnvViolation,
  isPublicHttpsUrl,
  isTurnstileTestKey,
  runningAppEnv,
  type AppEnv,
} from "@artisankatha/shared"
import { PHASE_PRODUCTION_BUILD } from "next/constants"
import { z } from "zod"

import { mediaUrls } from "./media"

// The one place the storefront reads process.env (ADR 0018). It reads once, into a frozen env
// of one of two shapes. A build (next build) needs only the public values, which Next.js writes
// into the pages, so a build holds no secret. A run (next dev, next start) needs every value,
// and src/instrumentation.ts reads them as the server starts: a missing or wrong value stops the
// start, and the refusal lists each one.

export type Phase = "build" | "run"
export type EnvSource = Readonly<Record<string, string | undefined>>

/** next build sets NEXT_PHASE in its own process. next dev and next start set none. */
export function detectPhase(source: EnvSource): Phase {
  return source.NEXT_PHASE === PHASE_PRODUCTION_BUILD ? "build" : "run"
}

// What each value must look like whenever it is set. Whether it must be set is decided below.
const httpUrl = z.url({ protocol: /^https?$/ })
// One address, or several parted by commas: where the photographs are served from (lib/media.ts).
const urlList = z
  .string()
  .refine(
    (value) => value.split(",").every((url) => httpUrl.safeParse(url.trim()).success),
    "a comma-separated list of http(s) addresses"
  )
// The key Next.js encrypts what a Server Action carries to the browser with: base64 of an AES key
// of 16, 24 or 32 bytes, as Next.js takes it (openssl rand -base64 32).
const aesKey = z
  .string()
  .refine(
    (value) =>
      /^[A-Za-z0-9+/]+={0,2}$/.test(value) &&
      value.length % 4 === 0 &&
      [16, 24, 32].includes(Buffer.from(value, "base64").length),
    "base64 of a 16, 24 or 32-byte key"
  )

const Shape = z.object({
  APP_ENV: z.enum(APP_ENVS).default("development"),
  NODE_ENV: z.string().optional(),
  MEDUSA_BACKEND_URL: httpUrl.optional(),
  MEDUSA_PUBLISHABLE_KEY: z
    .string()
    .regex(/^pk_[A-Za-z0-9]+$/, "a publishable key (pk_…)")
    .optional(),
  REVALIDATE_SECRET: z.string().min(32, "at least 32 characters").optional(),
  NEXT_SERVER_ACTIONS_ENCRYPTION_KEY: aesKey.optional(),
  NEXT_PUBLIC_SITE_URL: httpUrl.optional(),
  NEXT_PUBLIC_MEDIA_URL: urlList.optional(),
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: z.string().optional(),
})
type Values = z.infer<typeof Shape>

/** The values Next.js writes into the pages at build. A shopper's browser may see them. */
type PublicEnv = Readonly<{
  siteUrl: string
  mediaUrl: string
  /**
   * The security check's site key (ADR 0135). Absent: Register, Forgot and a cash order show no
   * check, which development allows, and production refuses.
   */
  turnstileSiteKey: string | undefined
}>

/** The values only the storefront's server reads. */
type ServerEnv = Readonly<{
  medusaBackendUrl: string
  medusaPublishableKey: string
  /** What the backend sends to drop a cached read (app/api/revalidate/route.ts). */
  revalidateSecret: string
}>

export type StorefrontEnv =
  | Readonly<{ phase: "build"; appEnv: AppEnv; public: PublicEnv }>
  | Readonly<{ phase: "run"; appEnv: AppEnv; public: PublicEnv; server: ServerEnv }>

/** Checks a source of settings for one phase: a frozen env, or one Error that lists every fault. */
export function parseStorefrontEnv(source: EnvSource, phase: Phase): StorefrontEnv {
  const values = parseShape(source, phase)
  const appEnv = values.APP_ENV
  const violations: string[] = []

  const required = (name: keyof Values): string => {
    const value = values[name]
    if (value === undefined) {
      violations.push(`${name}: required`)
      return ""
    }
    return value
  }

  const publicEnv = Object.freeze({
    siteUrl: required("NEXT_PUBLIC_SITE_URL"),
    mediaUrl: required("NEXT_PUBLIC_MEDIA_URL"),
    turnstileSiteKey: values.NEXT_PUBLIC_TURNSTILE_SITE_KEY,
  })

  if (phase === "build") {
    if (violations.length > 0) refuse(source, phase, violations)
    return Object.freeze({ phase, appEnv, public: publicEnv })
  }

  const appEnvIssue = appEnvViolation(source)
  if (appEnvIssue) violations.push(appEnvIssue)

  const server = Object.freeze({
    medusaBackendUrl: required("MEDUSA_BACKEND_URL"),
    medusaPublishableKey: required("MEDUSA_PUBLISHABLE_KEY"),
    revalidateSecret: required("REVALIDATE_SECRET"),
  })
  // Next.js reads the Server Actions key itself at each start, in place of the one next build
  // writes into the image, which anyone who can read the image holds (ADR 0146). So production
  // needs one of its own.
  if (appEnv === "production" && values.NEXT_SERVER_ACTIONS_ENCRYPTION_KEY === undefined) {
    violations.push("NEXT_SERVER_ACTIONS_ENCRYPTION_KEY: required in production")
  }

  // The addresses a shopper's browser opens: https on a public host in production. The backend's
  // address is on the store's own network, and stays plain.
  if (appEnv === "production") {
    const site = values.NEXT_PUBLIC_SITE_URL
    if (site !== undefined && !isPublicHttpsUrl(site)) {
      violations.push("NEXT_PUBLIC_SITE_URL: https on a public host in production")
    }
    if (!mediaUrls(values.NEXT_PUBLIC_MEDIA_URL).every((url) => isPublicHttpsUrl(url.href))) {
      violations.push("NEXT_PUBLIC_MEDIA_URL: https on a public host in production")
    }
  }

  // Production checks every form a robot would abuse, with its widget's own key: Cloudflare's test
  // keys pass or fail any shopper (ADR 0135). Development may run without the check.
  if (appEnv === "production") {
    const siteKey = values.NEXT_PUBLIC_TURNSTILE_SITE_KEY
    if (siteKey === undefined) {
      violations.push("NEXT_PUBLIC_TURNSTILE_SITE_KEY: required in production")
    } else if (isTurnstileTestKey(siteKey)) {
      violations.push("NEXT_PUBLIC_TURNSTILE_SITE_KEY: a Cloudflare test key in production")
    }
  }

  if (violations.length > 0) refuse(source, phase, violations)
  return Object.freeze({ phase, appEnv, public: publicEnv, server })
}

// A blank value is an unset value: `NAME=` in an env file loads as "".
function withoutBlanks(source: EnvSource): Record<string, string> {
  const values: Record<string, string> = {}
  for (const [name, value] of Object.entries(source)) {
    if (value !== undefined && value !== "") values[name] = value
  }
  return values
}

function parseShape(source: EnvSource, phase: Phase): Values {
  const parsed = Shape.safeParse(withoutBlanks(source))
  if (!parsed.success) {
    refuse(
      source,
      phase,
      parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`)
    )
  }
  return parsed.data
}

/** Stops the build or the start. Each line names a setting and says what is wrong, never its value. */
function refuse(source: EnvSource, phase: Phase, lines: string[]): never {
  // The APP_ENV the process runs as: a production-mode process that was given none has none.
  const appEnv = runningAppEnv(source)
  const which = appEnv === undefined ? "no APP_ENV" : `APP_ENV=${appEnv}`
  throw new Error(
    `Invalid storefront environment (${which}, phase=${phase}):\n${lines
      .map((line) => `- ${line}`)
      .join("\n")}`
  )
}

// Each name written out in full: Next.js writes a NEXT_PUBLIC_ value into the code only where it
// sees process.env.NAME, never through a loop.
function readProcessEnv(): EnvSource {
  return {
    NEXT_PHASE: process.env.NEXT_PHASE,
    APP_ENV: process.env.APP_ENV,
    NODE_ENV: process.env.NODE_ENV,
    MEDUSA_BACKEND_URL: process.env.MEDUSA_BACKEND_URL,
    MEDUSA_PUBLISHABLE_KEY: process.env.MEDUSA_PUBLISHABLE_KEY,
    REVALIDATE_SECRET: process.env.REVALIDATE_SECRET,
    NEXT_SERVER_ACTIONS_ENCRYPTION_KEY: process.env.NEXT_SERVER_ACTIONS_ENCRYPTION_KEY,
    NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
    NEXT_PUBLIC_MEDIA_URL: process.env.NEXT_PUBLIC_MEDIA_URL,
    NEXT_PUBLIC_TURNSTILE_SITE_KEY: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY,
  }
}

let cached: StorefrontEnv | undefined

/** The storefront's settings, read from process.env once. */
export function env(): StorefrontEnv {
  if (!cached) {
    const source = readProcessEnv()
    cached = parseStorefrontEnv(source, detectPhase(source))
  }
  return cached
}

/** The server's own values. A build has none, since a page that next build makes ahead of time never calls Medusa. */
export function serverEnv(): ServerEnv {
  const current = env()
  if (current.phase === "build") {
    throw new Error(
      "The server values are not read during next build: a page that next build makes ahead of time called Medusa"
    )
  }
  return current.server
}
