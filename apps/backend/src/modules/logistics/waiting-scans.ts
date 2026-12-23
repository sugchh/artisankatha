import { z } from "@medusajs/framework/zod"

// The courier's scans that wait on their shipment (ADR 0171): each from the moment that Shiprocket told
// of it until the store has taken it. Shiprocket tells of a scan once, whatever the store answers.

const WaitingScan = z.object({
  label: z.string(),
  /** Shiprocket's IST time for it, if it gave one, and when the store was told, as an ISO instant. */
  timestamp: z.string().nullable(),
  received: z.string(),
  /** How often taking it has failed, and when last. One that waits for a change of the order hasn't. */
  tries: z.number(),
  tried_at: z.string().nullable(),
  /** Whether the operator has been told that it couldn't be taken. */
  told: z.boolean(),
})
export type WaitingScan = z.infer<typeof WaitingScan>

/** The scans that a shipment row keeps, in the order that they came. */
export const waitingScans = (kept: unknown): WaitingScan[] =>
  z.array(WaitingScan).catch([]).parse(kept)

/** The code of a scan that failed since the operator has a change of its order open. */
export const WAITS_FOR_CHANGE = "waits_for_change"

/** The job runs every five minutes, a moment sooner or later. */
const TRY_AGAIN_MS = 58 * 60_000
/** Once an hour for three days, as the follow-up job tries everything else. */
const TRIES = 72

/** The scan that waits after one more: a second with a status that waits already is that one. */
export function withScan(
  scans: readonly WaitingScan[],
  { label, timestamp, received }: Pick<WaitingScan, "label" | "timestamp" | "received">
): WaitingScan[] {
  if (scans.some((one) => one.label === label)) return [...scans]
  return [...scans, { label, timestamp, received, tries: 0, tried_at: null, told: false }]
}

/** Whether the job takes a scan up again in this run. */
export const isDue = ({ tried_at }: WaitingScan, now: Date): boolean =>
  tried_at === null || now.getTime() - new Date(tried_at).getTime() >= TRY_AGAIN_MS

/** A scan after a try that failed, or null once the store gives it up. */
export function afterFailure(
  scan: WaitingScan,
  code: string | undefined,
  now: Date
): WaitingScan | null {
  if (code === WAITS_FOR_CHANGE) return { ...scan, told: true }
  const tries = scan.tries + 1
  return tries < TRIES ? { ...scan, tries, tried_at: now.toISOString(), told: true } : null
}
