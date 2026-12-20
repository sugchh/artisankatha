import { readFileSync } from "node:fs"
import path from "node:path"
import { parseEnv } from "node:util"

import {
  APP_ENVS,
  appEnvViolation,
  inProductionMode,
  isGitSha,
  isPlainUrl,
  isPublicHttpsUrl,
  isTurnstileTestKey,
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

/**
 * The arguments of the script medusa exec runs: the words after `--`. Medusa's CLI refuses an
 * option it doesn't know, such as `--check`, before the script runs, and the words after `--`
 * reach neither the script's `args` nor an error.
 */
export function scriptArguments(argv: readonly string[]): readonly string[] {
  const separator = argv.indexOf("--")
  return separator === -1 ? [] : argv.slice(separator + 1)
}

// The scripts that write demo data, by file name without its extension: the seed imports the old
// store's pieces, its preview publishes them, and the old store's test customer signs in with no
// emailed code. None runs outside development and test.
const DEMO_DATA_SCRIPTS = new Set(["seed", "seed-preview", "create-test-customer"])

// The file medusa exec runs, found as Medusa's CLI finds it. Its own options (--verbose, --json,
// --no-color) are switches, which may come between exec and the file, with a value joined by `=`
// or after them as true or false, so the search skips them and such a value. The file may also be
// named as an option, `--file <path>` or `--file=<path>`, which the CLI's yargs reads as the same
// positional. After `--` the CLI takes no file, and neither does this.
function execFile(argv: readonly string[]): string | undefined {
  const exec = argv.indexOf("exec")
  if (exec === -1) return undefined
  for (let at = exec + 1; at < argv.length; at += 1) {
    const token = argv[at] ?? ""
    if (token === "--") return undefined
    if (token.startsWith("--file=")) return token.slice("--file=".length)
    if (token === "--file") return argv[at + 1]
    if (!token.startsWith("-")) return token
    const value = argv[at + 1]
    if (!token.includes("=") && (value === "true" || value === "false")) at += 1
  }
  return undefined
}

/**
 * Why a script that writes demo data may not run in this environment: any APP_ENV but development
 * or test, or a production-mode process given none. Nothing when it may.
 */
export function demoDataRefusal(source: EnvSource, script: string): string | undefined {
  const appEnv = runningAppEnv(source)
  if (appEnv === "development" || appEnv === "test") return undefined
  const running = appEnv ? `APP_ENV=${appEnv}` : "a production-mode process with no APP_ENV"
  return `seed_refused_production: ${script} runs only with APP_ENV development or test, and this is ${running}; production's catalogue and customers are never made by a script`
}

/**
 * Why this process may not run, when it is medusa exec running a script that writes demo data as
 * any APP_ENV but development or test; nothing otherwise. The APP_ENV is the one the process runs
 * as, so a production-mode process that was given none is refused too. This module loads before
 * medusa exec loads the script, so the refusal comes first, before the settings are checked: a
 * production environment is refused for being production, never for a missing setting.
 */
export function seedRefusal(source: EnvSource, argv: readonly string[]): string | undefined {
  const file = execFile(argv)
  if (file === undefined) return undefined
  const script = path.basename(file).replace(/\.[cm]?[jt]s$/, "")
  return DEMO_DATA_SCRIPTS.has(script) ? demoDataRefusal(source, script) : undefined
}

// What each value must look like whenever it is set. Whether it must be set is decided below.
const httpUrl = z.url({ protocol: /^https?$/ })
// An address an email links to, in every APP_ENV (ADR 0139).
const linkUrl = httpUrl.refine(
  isPlainUrl,
  "a plain address: no user, password, query, fragment or *"
)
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
  // The storefront as a shopper opens it: an email's links and its mark point there.
  STOREFRONT_URL: linkUrl.optional(),
  // Admin as the operator opens it: the new-order alert links to the order there.
  ADMIN_URL: linkUrl.optional(),
  // The inbox the operator reads the new-order alert in (ADR 0139). z.email refuses a line break,
  // which would start a header of its own.
  ORDER_ALERT_EMAIL: z.email().optional(),
  // The storefront on the store's own network, so plain http is allowed in production too.
  STOREFRONT_INTERNAL_URL: httpUrl.optional(),
  REVALIDATE_SECRET: z.string().optional(),
  // The key the emailed code is kept under as an HMAC, so a copy of the database can't be read
  // for a live code (ADR 0130).
  OTP_HASH_SECRET: z.string().optional(),
  // The key the order link's token is signed under, so only the store can mint a link that opens
  // an order (ADR 0145).
  ORDER_LINK_SECRET: z.string().optional(),
  RAZORPAY_KEY_ID: z
    .string()
    .regex(/^rzp_(test|live)_[A-Za-z0-9]+$/, "a Razorpay key id (rzp_test_… or rzp_live_…)")
    .optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
  // The tests' fake Razorpay (tests/fakes, ADR 0118). Unset, the store asks Razorpay itself.
  RAZORPAY_API_BASE_URL: httpUrl.optional(),
  // Shiprocket's API user, which the delivery check signs in as, and the token its tracking webhook
  // sends (ADR 0143).
  SHIPROCKET_EMAIL: z.email().optional(),
  SHIPROCKET_PASSWORD: z.string().optional(),
  SHIPROCKET_WEBHOOK_TOKEN: z.string().optional(),
  // The tests' fake Shiprocket (tests/fakes, ADR 0118). Unset, the store asks Shiprocket itself.
  SHIPROCKET_API_BASE_URL: httpUrl.optional(),
  // Where Admin's photographs are kept: local, the backend's own folder, whatever R2's settings
  // say. Both kinds of test set it, so no test writes to a real bucket (ADR 0115).
  FILE_STORAGE: z.enum(["local"]).optional(),
  // Cloudflare R2, through its S3 API: where Admin's photographs are kept (ADR 0115).
  S3_ENDPOINT: httpUrl.optional(),
  S3_BUCKET: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  S3_FILE_URL: httpUrl.optional(),
  S3_REGION: z.string().optional(),
  S3_PREFIX: z.string().optional(),
  // Amazon SES, which sends the store's email: its region, the address it sends from, and an IAM
  // user's key that may only send (ADR 0127). z.email refuses a line break, which would start a
  // header of its own.
  SES_REGION: z
    .string()
    .regex(/^[a-z]{2}(-[a-z]+)+-\d$/, "an AWS region, such as ap-south-1")
    .optional(),
  SES_SENDER_EMAIL: z.email().optional(),
  SES_ACCESS_KEY_ID: z.string().optional(),
  SES_SECRET_ACCESS_KEY: z.string().optional(),
  // The tests' fake SES (tests/fakes, ADR 0127). Unset, the store asks SES itself.
  SES_API_BASE_URL: httpUrl.optional(),
  // Google sign-in: the id and the secret of an OAuth client from Google Cloud (ADR 0134).
  GOOGLE_CLIENT_ID: z
    .string()
    .regex(
      /^[\w-]+\.apps\.googleusercontent\.com$/,
      "a Google client id (….apps.googleusercontent.com)"
    )
    .optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  // Cloudflare's security check (Turnstile): the secret of the widget the storefront shows, which
  // asks Cloudflare whether a shopper's token is good (ADR 0135).
  TURNSTILE_SECRET_KEY: z.string().optional(),
  // The tests' fake Cloudflare (tests/fakes). Unset, the store asks Cloudflare itself.
  TURNSTILE_API_BASE_URL: httpUrl.optional(),
  // Sentry's address for this app's error reports, its project's DSN (ADR 0150).
  SENTRY_DSN: httpUrl.optional(),
  // The commit the image is built from, which its Dockerfile sets: the release in an error report.
  GIT_SHA: z.string().refine(isGitSha, "a whole git SHA, 40 characters").optional(),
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
  /** The storefront's address as a shopper opens it, which an email's links and mark use. */
  storefrontUrl: string
  /** Admin's address as the operator opens it, which the new-order alert links into. */
  adminUrl: string
  /** Absent: no new-order alert goes, and the backend logs that it didn't (ADR 0139). */
  orderAlertEmail: string | undefined
  /** Where the backend asks the storefront to drop a cache tag (lib/storefront-revalidate.ts). */
  storefrontInternalUrl: string
  /** What the storefront's POST /api/revalidate asks for: the same value in both apps. */
  revalidateSecret: string
  /** The key Register's emailed code is kept under, as an HMAC (ADR 0130). */
  otpHashSecret: string
  /** The key the order link's token is signed under (ADR 0145). */
  orderLinkSecret: string
  /** Absent: the store takes cash only (ADR 0010). */
  razorpay: RazorpaySettings | undefined
  /**
   * Absent: the store can't ask about a PIN code, so the delivery check and an order stop with an
   * error, and every courier event is refused.
   */
  shiprocket: ShiprocketSettings | undefined
  /** Absent: photographs are kept in the backend's own folder and served under /static. */
  s3: S3Settings | undefined
  /** Absent: the store sends no email, and a send fails with Medusa's "no provider" error. */
  email: EmailSettings | undefined
  /** Absent: Medusa has no Google provider, so Continue with Google goes back to Sign in. */
  google: GoogleClient | undefined
  /** Absent: Register, Forgot and a cash order run without the security check (ADR 0135). */
  turnstile: TurnstileSettings | undefined
  /** Absent: a failure is a log line alone, and nothing goes to Sentry (ADR 0150). */
  sentryDsn: string | undefined
  /** The commit the image is built from. Absent outside an image. */
  release: string | undefined
}>

/** Razorpay's key and the webhook's secret, and where its calls go: absent, to Razorpay itself. */
type RazorpaySettings = Readonly<{
  keyId: string
  keySecret: string
  webhookSecret: string
  apiBaseUrl: string | undefined
}>

/**
 * Shiprocket's API user, the token its tracking webhook carries, and where its calls go: absent, to
 * Shiprocket itself.
 */
type ShiprocketSettings = Readonly<{
  email: string
  password: string
  /** What POST /webhooks/courier-events asks for in `x-api-key` (ADR 0143). */
  webhookToken: string
  apiBaseUrl: string | undefined
}>

/** The R2 bucket that keeps Admin's photographs, and the public address that serves them. */
type S3Settings = Readonly<{
  endpoint: string
  bucket: string
  accessKeyId: string
  secretAccessKey: string
  fileUrl: string
  region: string
  prefix: string
}>

/**
 * Amazon SES: where it runs, the address it sends from, a key that may only send, and where its
 * calls go.
 */
export type EmailSettings = Readonly<{
  region: string
  senderEmail: string
  accessKeyId: string
  secretAccessKey: string
  /** Absent: SES itself. Set: the tests' fake. */
  apiBaseUrl: string | undefined
}>

/** The OAuth client that Google sign-in runs under (ADR 0134). */
type GoogleClient = Readonly<{ clientId: string; clientSecret: string }>

/** The security check's secret, and where its calls go (ADR 0135). */
export type TurnstileSettings = Readonly<{
  secretKey: string
  /** Absent: Cloudflare itself. Set: the tests' fake. */
  apiBaseUrl: string | undefined
}>

export type BackendConfig = Readonly<{ phase: "build"; appEnv: AppEnv }> | RuntimeConfig

// The store makes these itself: Medusa signs its tokens and cookies with the first two, the
// storefront asks for the third (ADR 0050), the emailed code is kept under the fourth (ADR 0130),
// the courier's webhook carries the fifth, which Shiprocket's group may leave unset (ADR 0143),
// and the order link's token is signed under the sixth (ADR 0145).
const OWN_SECRETS = [
  "JWT_SECRET",
  "COOKIE_SECRET",
  "REVALIDATE_SECRET",
  "OTP_HASH_SECRET",
  "SHIPROCKET_WEBHOOK_TOKEN",
  "ORDER_LINK_SECRET",
] as const
// Any secret, the store's own or an outside service's, is refused when it is a placeholder.
const SECRETS = [
  ...OWN_SECRETS,
  "RAZORPAY_KEY_SECRET",
  "RAZORPAY_WEBHOOK_SECRET",
  "SHIPROCKET_PASSWORD",
  "S3_SECRET_ACCESS_KEY",
  "SES_SECRET_ACCESS_KEY",
  "GOOGLE_CLIENT_SECRET",
  "TURNSTILE_SECRET_KEY",
] as const
const PLACEHOLDER = /supersecret|changeme|your_|replace_|generate_/i
// The web addresses whose pages may call the backend from a browser.
const ORIGIN_LISTS = ["STORE_CORS", "ADMIN_CORS", "AUTH_CORS"] as const
// Each development value of .env.example that would be dangerous in production carries this
// mark, so production, and any process in production mode, refuses it.
const NOT_FOR_PRODUCTION = /not-for-production/i
// The settings that send an outside service's calls to the tests' fakes (ADR 0118).
const FAKE_ADDRESSES = [
  "RAZORPAY_API_BASE_URL",
  "SHIPROCKET_API_BASE_URL",
  "SES_API_BASE_URL",
  "TURNSTILE_API_BASE_URL",
] as const

/** Checks a source of settings for one phase: a frozen config, or one MedusaError that lists every fault. */
export function parseBackendEnv(source: EnvSource, phase: Phase): BackendConfig {
  const values = parseShape(source, phase)
  const appEnv = values.APP_ENV
  if (phase === "build") return Object.freeze({ phase, appEnv })

  const violations = secretFaults(values)
  const appEnvIssue = appEnvViolation(source)
  if (appEnvIssue) violations.push(appEnvIssue)
  if (appEnv === "production") violations.push(...corsFaults(values), ...publicUrlFaults(values))
  // Nobody watches the server's log, so production reports its failures to Sentry (ADR 0150).
  if (appEnv === "production" && values.SENTRY_DSN === undefined) {
    violations.push("SENTRY_DSN: required in production")
  }
  if (appEnv === "production" || inProductionMode(values.NODE_ENV)) {
    violations.push(...markedFaults(values), ...fakeFaults(values))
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
    storefrontUrl: required("STOREFRONT_URL"),
    adminUrl: required("ADMIN_URL"),
    orderAlertEmail: orderAlertEmail(values, appEnv, violations),
    storefrontInternalUrl: required("STOREFRONT_INTERNAL_URL"),
    revalidateSecret: required("REVALIDATE_SECRET"),
    otpHashSecret: required("OTP_HASH_SECRET"),
    orderLinkSecret: required("ORDER_LINK_SECRET"),
    razorpay: razorpayKeys(values, appEnv, violations),
    shiprocket: shiprocketUser(values, violations),
    s3: s3Settings(values, appEnv, violations),
    email: sesSettings(values, appEnv, violations),
    google: googleClient(values, appEnv, violations),
    turnstile: turnstileSettings(values, appEnv, violations),
    sentryDsn: values.SENTRY_DSN,
    release: values.GIT_SHA,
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

// The addresses an email links to, the storefront for a shopper and Admin for the operator, and
// Sentry's own.
const PUBLIC_URLS = ["STOREFRONT_URL", "ADMIN_URL", "SENTRY_DSN"] as const

// An email's links reach a browser, and an error report crosses the internet, so in production they
// are https on a public host.
function publicUrlFaults(values: Values): string[] {
  return PUBLIC_URLS.filter((name) => {
    const url = values[name]
    return url !== undefined && !isPublicHttpsUrl(url)
  }).map((name) => `${name}: https on a public host in production`)
}

// The operator learns of each new order from its alert, so production needs an inbox for it.
// Development and test may leave it out, and then send no alert (ADR 0139).
function orderAlertEmail(values: Values, appEnv: AppEnv, violations: string[]): string | undefined {
  const email = values.ORDER_ALERT_EMAIL
  if (email === undefined && appEnv === "production") {
    violations.push("ORDER_ALERT_EMAIL: required in production")
  }
  return email
}

// No fake ever stands in for an outside service in production, nor in production mode whatever
// APP_ENV says: a fake must never decide that an order is paid.
function fakeFaults(values: Values): string[] {
  return FAKE_ADDRESSES.filter((name) => values[name] !== undefined).map(
    (name) => `${name}: the tests' fake, never in production`
  )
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
  const { RAZORPAY_WEBHOOK_SECRET: webhookSecret, RAZORPAY_API_BASE_URL: apiBaseUrl } = values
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
  return Object.freeze({ keyId, keySecret, webhookSecret, apiBaseUrl })
}

const SHIPROCKET_GROUP = [
  "SHIPROCKET_EMAIL",
  "SHIPROCKET_PASSWORD",
  "SHIPROCKET_WEBHOOK_TOKEN",
] as const

// Shiprocket's API user, its email and its password, and the webhook's token, all three or none
// (ADR 0143): a store that books parcels through Shiprocket takes its scans too.
function shiprocketUser(values: Values, violations: string[]): ShiprocketSettings | undefined {
  const missing = SHIPROCKET_GROUP.filter((name) => values[name] === undefined)
  if (missing.length === SHIPROCKET_GROUP.length) return undefined
  if (!hasEvery(values, SHIPROCKET_GROUP)) {
    violations.push(
      `${SHIPROCKET_GROUP.join(", ")}: all three or none (missing ${missing.join(", ")})`
    )
    return undefined
  }
  return Object.freeze({
    email: values.SHIPROCKET_EMAIL,
    password: values.SHIPROCKET_PASSWORD,
    webhookToken: values.SHIPROCKET_WEBHOOK_TOKEN,
    apiBaseUrl: values.SHIPROCKET_API_BASE_URL,
  })
}

const S3_GROUP = [
  "S3_ENDPOINT",
  "S3_BUCKET",
  "S3_ACCESS_KEY_ID",
  "S3_SECRET_ACCESS_KEY",
  "S3_FILE_URL",
  "S3_REGION",
  "S3_PREFIX",
] as const

/** Whether every named value is set: the values then hold each as a string. */
function hasEvery<Name extends keyof Values>(
  values: Values,
  names: readonly Name[]
): values is Values & Record<Name, string> {
  return names.every((name) => values[name] !== undefined)
}

// R2's seven values, all or none: without them Admin's photographs stay in the backend's own
// folder. FILE_STORAGE=local keeps them there whatever .env holds: a test sets it, since Medusa's
// loadEnv fills a blank value from .env. Production keeps every photograph in R2, served from the
// store's own domain: r2.dev is Cloudflare's development address, and limited.
function s3Settings(values: Values, appEnv: AppEnv, violations: string[]): S3Settings | undefined {
  const production = appEnv === "production"
  const missing = S3_GROUP.filter((name) => values[name] === undefined)
  if (production && values.FILE_STORAGE === "local") {
    violations.push("FILE_STORAGE: R2 in production, not local")
  }
  if (missing.length === S3_GROUP.length) {
    if (production) violations.push(`${S3_GROUP.join(", ")}: required in production`)
    return undefined
  }
  if (!hasEvery(values, S3_GROUP)) {
    violations.push(`${S3_GROUP.join(", ")}: all seven or none (missing ${missing.join(", ")})`)
    return undefined
  }
  if (production) {
    for (const name of ["S3_ENDPOINT", "S3_FILE_URL"] as const) {
      if (!isPublicHttpsUrl(values[name])) {
        violations.push(`${name}: https on a public host in production`)
      }
    }
    if (new URL(values.S3_FILE_URL).hostname.endsWith(".r2.dev")) {
      violations.push("S3_FILE_URL: the store's own domain in production, not r2.dev")
    }
  }
  if (values.FILE_STORAGE === "local") return undefined
  return Object.freeze({
    endpoint: values.S3_ENDPOINT,
    bucket: values.S3_BUCKET,
    accessKeyId: values.S3_ACCESS_KEY_ID,
    secretAccessKey: values.S3_SECRET_ACCESS_KEY,
    fileUrl: values.S3_FILE_URL,
    region: values.S3_REGION,
    prefix: values.S3_PREFIX,
  })
}

// Google's client id and secret, both or none: without them nobody can sign in with Google, which
// development and the tests allow. Production's Sign in and Register offer Google, so it needs
// both.
function googleClient(
  values: Values,
  appEnv: AppEnv,
  violations: string[]
): GoogleClient | undefined {
  const { GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: clientSecret } = values
  if (clientId === undefined && clientSecret === undefined) {
    if (appEnv === "production") {
      violations.push("GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET: required in production")
    }
    return undefined
  }
  if (clientId === undefined || clientSecret === undefined) {
    violations.push("GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET: both or none")
    return undefined
  }
  return Object.freeze({ clientId, clientSecret })
}

// The security check's secret: without it Register, Forgot and a cash order run unchecked, which
// development and a fresh clone allow (ADR 0135). Production checks every one of them, with a
// widget's own secret: Cloudflare's published test secrets pass any token.
function turnstileSettings(
  values: Values,
  appEnv: AppEnv,
  violations: string[]
): TurnstileSettings | undefined {
  const secretKey = values.TURNSTILE_SECRET_KEY
  if (secretKey === undefined) {
    if (appEnv === "production") violations.push("TURNSTILE_SECRET_KEY: required in production")
    return undefined
  }
  // A test key passes any token, as a fake would, so production mode refuses it too.
  if (
    (appEnv === "production" || inProductionMode(values.NODE_ENV)) &&
    isTurnstileTestKey(secretKey)
  ) {
    violations.push("TURNSTILE_SECRET_KEY: a Cloudflare test key in production")
  }
  return Object.freeze({ secretKey, apiBaseUrl: values.TURNSTILE_API_BASE_URL })
}

const SES_GROUP = [
  "SES_REGION",
  "SES_SENDER_EMAIL",
  "SES_ACCESS_KEY_ID",
  "SES_SECRET_ACCESS_KEY",
] as const

// SES's four values, all or none: without them the store sends no email, which development and
// the tests allow. Production sends every order's email, so it needs all four.
function sesSettings(
  values: Values,
  appEnv: AppEnv,
  violations: string[]
): EmailSettings | undefined {
  const missing = SES_GROUP.filter((name) => values[name] === undefined)
  if (missing.length === SES_GROUP.length) {
    if (appEnv === "production") violations.push(`${SES_GROUP.join(", ")}: required in production`)
    return undefined
  }
  if (!hasEvery(values, SES_GROUP)) {
    violations.push(`${SES_GROUP.join(", ")}: all four or none (missing ${missing.join(", ")})`)
    return undefined
  }
  return Object.freeze({
    region: values.SES_REGION,
    senderEmail: values.SES_SENDER_EMAIL,
    accessKeyId: values.SES_ACCESS_KEY_ID,
    secretAccessKey: values.SES_SECRET_ACCESS_KEY,
    apiBaseUrl: values.SES_API_BASE_URL,
  })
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

// A script that writes demo data stops here in production, before anything else is read.
const refusedSeed = seedRefusal(process.env, process.argv)
if (refusedSeed) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, refusedSeed)

// A process that runs as development fills what .env doesn't hold from .env.example, as the
// storefront does. One that runs as none reads nothing more (ADR 0023). A value already set stays,
// as process.loadEnvFile keeps it. The module writes the values itself, since loadEnvFile writes
// to Node's own process.env, which a Jest test that loads this module afresh doesn't see.
if (runningAppEnv(process.env) === "development") {
  const example = parseEnv(readFileSync(".env.example", "utf8"))
  for (const [name, value] of Object.entries(example)) process.env[name] ??= value
}

/** The backend's settings, read from process.env once, as this module loads. */
export const config: BackendConfig = parseBackendEnv(process.env, detectPhase(process.argv))
