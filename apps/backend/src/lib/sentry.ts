import { setSourceMapsSupport } from "node:module"

import {
  istDate,
  sentryServerOptions,
  type BackendLabel,
  type SentryRuntime,
} from "@artisankatha/shared"
import * as Sentry from "@sentry/node"

import { config } from "../config/env"
import { now } from "./clock"

// Sentry on the backend (ADR 0150), and the one file that imports its SDK. It starts with the
// options both servers share (packages/shared/src/sentry.ts), from this app's SENTRY_DSN, which
// production needs. Without one nothing starts, and a capture sends nothing. `medusa start` starts
// it before it loads the app (instrumentation.ts). A script starts it at its first report, and often
// ends before the report has gone: its operator reads the terminal.

/** The options the backend's Sentry starts with, for a test that starts one which keeps its events. */
export function sentryOptions(runtime: SentryRuntime): Sentry.NodeOptions {
  return sentryServerOptions(runtime, Sentry)
}

/**
 * Starts Sentry, once in a process, when the settings have a DSN. From here on Node.js also reads
 * the map that medusa build writes into each of the store's own files as it loads one, so an
 * error's stack names the file and the line as they are written.
 */
export function startSentry(): void {
  if (Sentry.getClient() || config.phase !== "run" || !config.sentryDsn) return
  setSourceMapsSupport(true, { nodeModules: false, generatedCode: false })
  const { sentryDsn: dsn, appEnv: environment, release } = config
  Sentry.init(sentryOptions({ dsn, environment, release }))
}

/**
 * The labels whose every record is an issue of its own in Sentry (ADRs 0195 and 0207). Any other label is one
 * issue, as Sentry makes one of what has one stack: what it names fails again until it is put right, and
 * the issue's latest events have the ids. These are told once, and an issue that is still open for one
 * account or one parcel would take the next one's in without an email.
 */
const AN_ISSUE_EACH: readonly string[] = ["limit_reached", "scan_unmatched"]
/**
 * The labels whose every record is a new issue each day too, by the day in India (ADR 0206). Such a report
 * comes once a day for as long as something waits for the operator, and Sentry emails them of an issue only
 * as it opens.
 */
const AN_ISSUE_A_DAY: readonly string[] = ["returned_not_refunded", "refund_failed", "job_silent"]

/** The tags of a report. Its label has a place in the shared lists, or is the script's that tries Sentry. */
type Tags = Readonly<Record<string, string>> & Readonly<{ label?: BackendLabel | "error_check" }>

/**
 * Sends an error to Sentry under fixed tags: a label, ids, a route's pattern, a status. Never a
 * path or a shopper's words.
 */
export function captureError(error: unknown, tags: Tags): void {
  startSentry()
  const fingerprint = issueOf(tags)
  Sentry.captureException(asError(error, tags.label), { tags, ...(fingerprint && { fingerprint }) })
}

/** What names the issue that a report belongs to, or null for one that Sentry groups by its stack. */
function issueOf(tags: Tags): string[] | null {
  const label = tags.label ?? ""
  if (AN_ISSUE_EACH.includes(label)) return Object.values(tags)
  return AN_ISSUE_A_DAY.includes(label) ? [...Object.values(tags), istDate(now())] : null
}

/** Waits until every report has gone, 10 seconds at most: whether they all went. For a script. */
export function reportsSent(): Promise<boolean> {
  return Sentry.flush(10_000)
}

/**
 * The thrown value as an error Sentry can name. A workflow rejects with a plain copy of its error,
 * stack and cause and all, and with the SDK's own mark on one it has sent already, so the whole copy
 * is kept: Sentry reads the line that failed, and sends nothing twice. A sentence of the store's own
 * goes under its label.
 */
function asError(thrown: unknown, label = "Error"): Error {
  if (thrown instanceof Error) return thrown
  const copy = typeof thrown === "string" ? { message: thrown } : (thrown ?? {})
  const { name = label, message = "No words" } = copy as { name?: string; message?: string }
  return Object.assign(new Error(message), copy, { name, message })
}
