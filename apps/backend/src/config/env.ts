import {
  APP_ENVS,
  appEnvViolation,
  inProductionMode,
  isPublicHttpsUrl,
  runningAppEnv,
  type AppEnv,
} from "@artisankatha/shared"
import { loadEnv, MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

// The one place the backend reads process.env (ADR 0021). It reads once, as this module loads,
// into a frozen config of one of two shapes. A build (medusa build, the one command that only
// compiles) needs no value. A run (every other command that loads medusa-config.ts, and Jest)
// needs every value: a missing or wrong one stops it, and the refusal lists each one.

export type Phase = "build" | "run"
export type EnvSource = Readonly<Record<string, string | undefined>>

// medusa build only compiles. Only the command's first word counts, so an argument named build,
// as in medusa exec <script> build, still gets every check.
export function detectPhase(argv: readonly string[]): Phase {
  return argv[2] === "build" ? "build" : "run"
}

// What each value must look like whenever it is set. Whether it must be set is decided below.
const httpUrl = z.url({ protocol: /^https?$/ })
const originList = z
  .string()
  .refine(
    (value) => value.split(",").every((origin) => httpUrl.safeParse(origin.trim()).success),
    "a comma-separated list of http(s) origins"
  )

const Shape = z.object({
  APP_ENV: z.enum(APP_ENVS).default("development"),
  NODE_ENV: z.string().optional(),
  // Medusa reads these three itself. They are checked here, so a typo is named at start.
  PORT: z.coerce.number().int().min(1).max(65535).optional(),
  LOG_LEVEL: z.enum(["error", "warn", "info", "http", "verbose", "debug", "silly"]).optional(),
  MEDUSA_DISABLE_TELEMETRY: z.enum(["true", "false"]).optional(),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }).optional(),
  REDIS_URL: z.url({ protocol: /^rediss?$/ }).optional(),
  JWT_SECRET: z.string().optional(),
  COOKIE_SECRET: z.string().optional(),
  STORE_CORS: originList.optional(),
  ADMIN_CORS: originList.optional(),
  AUTH_CORS: originList.optional(),
  // The storefront on the store's own network, so plain http is allowed in production too.
  STOREFRONT_INTERNAL_URL: httpUrl.optional(),
  REVALIDATE_SECRET: z.string().optional(),
  RAZORPAY_KEY_ID: z
    .string()
    .regex(/^rzp_(test|live)_[A-Za-z0-9]+$/, "a Razorpay key id (rzp_test_… or rzp_live_…)")
    .optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
})
type Values = z.infer<typeof Shape>

type RuntimeConfig = Readonly<{
  phase: "run"
  appEnv: AppEnv
  databaseUrl: string
  redisUrl: string
  jwtSecret: string
  cookieSecret: string
  storeCors: string
  adminCors: string
  authCors: string
  /** Where the backend asks the storefront to drop a cache tag (lib/storefront-revalidate.ts). */
  storefrontInternalUrl: string
  /** What the storefront's POST /api/revalidate asks for: the same value in both apps. */
  revalidateSecret: string
  /** Absent: the store takes cash only (ADR 0010). */
  razorpay: Readonly<{ keyId: string; keySecret: string; webhookSecret: string }> | undefined
}>

export type BackendConfig = Readonly<{ phase: "build"; appEnv: AppEnv }> | RuntimeConfig

// The store makes these itself: Medusa signs its tokens and cookies with the first two, and the
// storefront asks for the third (ADR 0050).
const OWN_SECRETS = ["JWT_SECRET", "COOKIE_SECRET", "REVALIDATE_SECRET"] as const
// Any secret, the store's own or Razorpay's, is refused when it is a placeholder.
const SECRETS = [...OWN_SECRETS, "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET"] as const
const PLACEHOLDER = /supersecret|changeme|your_|replace_|generate_/i
// The web addresses whose pages may call the backend from a browser.
const ORIGIN_LISTS = ["STORE_CORS", "ADMIN_CORS", "AUTH_CORS"] as const
// Each development value of .env.example that would be dangerous in production carries this
// mark, so production, and any process in production mode, refuses it.
const NOT_FOR_PRODUCTION = /not-for-production/i

/** Checks a source of settings for one phase: a frozen config, or one MedusaError that lists every fault. */
export function parseBackendEnv(source: EnvSource, phase: Phase): BackendConfig {
  const values = parseShape(source, phase)
  const appEnv = values.APP_ENV
  if (phase === "build") return Object.freeze({ phase, appEnv })

  const violations = secretFaults(values)
  const appEnvIssue = appEnvViolation(source)
  if (appEnvIssue) violations.push(appEnvIssue)
  if (appEnv === "production") violations.push(...corsFaults(values))
  if (appEnv === "production" || inProductionMode(values.NODE_ENV)) {
    violations.push(...markedFaults(values))
  }

  const required = (name: keyof Values): string => {
    const value = values[name]
    if (value === undefined) violations.push(`${name}: required`)
    return String(value ?? "")
  }

  const config = {
    phase,
    appEnv,
    databaseUrl: required("DATABASE_URL"),
    redisUrl: required("REDIS_URL"),
    jwtSecret: required("JWT_SECRET"),
    cookieSecret: required("COOKIE_SECRET"),
    storeCors: required("STORE_CORS"),
    adminCors: required("ADMIN_CORS"),
    authCors: required("AUTH_CORS"),
    storefrontInternalUrl: required("STOREFRONT_INTERNAL_URL"),
    revalidateSecret: required("REVALIDATE_SECRET"),
    razorpay: razorpayKeys(values, appEnv, violations),
  }

  if (violations.length > 0) refuse(source, phase, violations)
  return Object.freeze(config)
}

// A secret of the store's own of 32 characters or more, and no placeholder in any secret.
function secretFaults(values: Values): string[] {
  const faults: string[] = []
  for (const name of OWN_SECRETS) {
    const length = values[name]?.length ?? 32
    if (length < 32) faults.push(`${name}: at least 32 characters`)
  }
  for (const name of SECRETS) {
    if (PLACEHOLDER.test(values[name] ?? "")) faults.push(`${name}: a placeholder value`)
  }
  return faults
}

// In production the origins are https on a public host.
function corsFaults(values: Values): string[] {
  const faults: string[] = []
  for (const name of ORIGIN_LISTS) {
    const origins = values[name]?.split(",") ?? []
    if (!origins.every((origin) => isPublicHttpsUrl(origin.trim()))) {
      faults.push(`${name}: https origins on public hosts in production`)
    }
  }
  return faults
}

// No value carries the mark of .env.example's development values, in production mode too,
// whatever APP_ENV says. A process that runs as development reads the example, and a server
// must never sign tokens with a secret that is in git.
function markedFaults(values: Values): string[] {
  const faults: string[] = []
  for (const [name, value] of Object.entries(values)) {
    if (typeof value === "string" && NOT_FOR_PRODUCTION.test(value)) {
      faults.push(`${name}: marked not-for-production`)
    }
  }
  return faults
}

// Razorpay's key, its secret and the webhook's secret, all three or none: a store without them
// takes cash only. A test key belongs outside production, and a live key in it.
function razorpayKeys(values: Values, appEnv: AppEnv, violations: string[]) {
  const { RAZORPAY_KEY_ID: keyId, RAZORPAY_KEY_SECRET: keySecret } = values
  const { RAZORPAY_WEBHOOK_SECRET: webhookSecret } = values
  const expected = appEnv === "production" ? "rzp_live_" : "rzp_test_"
  if (keyId !== undefined && !keyId.startsWith(expected)) {
    const where = appEnv === "production" ? "in" : "outside"
    violations.push(`RAZORPAY_KEY_ID: a ${expected} key ${where} production`)
  }
  const given = [keyId, keySecret, webhookSecret].filter((value) => value !== undefined).length
  if (given === 0) return undefined
  if (keyId === undefined || keySecret === undefined || webhookSecret === undefined) {
    const names = "RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET"
    violations.push(`${names}: all three or none`)
    return undefined
  }
  return Object.freeze({ keyId, keySecret, webhookSecret })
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

/** Stops the start. Each line names a setting and says what is wrong, never its value. */
function refuse(source: EnvSource, phase: Phase, lines: string[]): never {
  // The APP_ENV the process runs as: a production-mode process that was given none has none.
  const appEnv = runningAppEnv(source)
  const which = appEnv === undefined ? "no APP_ENV" : `APP_ENV=${appEnv}`
  throw new MedusaError(
    MedusaError.Types.INVALID_DATA,
    `Invalid backend environment (${which}, phase=${phase}):\n${lines
      .map((line) => `- ${line}`)
      .join("\n")}`
  )
}

// Medusa's CLI has read .env by now. This adds .env.test under Jest, as Medusa's own projects do.
loadEnv(process.env.NODE_ENV || "development", process.cwd())

// A process that runs as development fills what .env doesn't hold from .env.example, as the
// storefront does. One that runs as none reads nothing more (ADR 0023).
if (runningAppEnv(process.env) === "development") process.loadEnvFile(".env.example")

/** The backend's settings, read from process.env once, as this module loads. */
export const config: BackendConfig = parseBackendEnv(process.env, detectPhase(process.argv))
