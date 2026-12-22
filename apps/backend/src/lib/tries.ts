import type { Event } from "@medusajs/framework/types"

import { now } from "./clock"

// How often Medusa's event bus tries an event whose subscriber fails (ADR 0164), in the one place
// that says it: the bus reads it (medusa-config.ts), and so does the rule that tells the last try.
// Only the subscribers that failed run again. The operator hears of a failure once the store has
// stopped trying, so a follow-up is told whether its run is the last (`lastTry`) and raises nothing
// in Sentry before it.

/** 8 tries in all. The wait before the next one starts at a minute and doubles. */
export const EVENT_TRIES = {
  attempts: 8,
  backoff: { type: "exponential", delay: 60_000 },
} as const

/** The waits before the last try, added up: 127 minutes. */
const LAST_TRY_AFTER_MS = EVENT_TRIES.backoff.delay * (2 ** (EVENT_TRIES.attempts - 1) - 1)

/** What a follow-up is told of its run. */
export type Run = Readonly<{
  /**
   * Whether nothing tries it again by itself, so a failure goes to Sentry. It does when nobody says:
   * the scripts and the follow-up job report at once.
   */
  lastTry?: boolean
}>

/**
 * Whether a subscriber's run for this event is its last try. Medusa 2.23.1 doesn't tell a subscriber
 * which try it is on, so it is read from the time: the last one can't start sooner than all the
 * waits after the event was published, and the one before it can start from 63 minutes on. An event
 * that doesn't say when it was published counts as on its last try.
 */
export function isLastTry({ metadata }: Pick<Event, "metadata">): boolean {
  const published = metadata?.published_at
  return !published || now().getTime() - published.getTime() >= LAST_TRY_AFTER_MS
}
