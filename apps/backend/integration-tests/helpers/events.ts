import { redisClient } from "../../src/lib/redis"
import { eventually } from "./ses"

// Medusa's event bus as the HTTP tests read it, in this Jest worker's Redis database (ADR 0164). An
// event is queued before the call that emits it answers, and runs a little later.

/** The queue Medusa's event bus keeps in Redis, as the first part of each of its keys. */
export const EVENTS_QUEUE = "RedisEventBusService:events-queue"

/**
 * Waits until every event emitted so far has run. One that Redis keeps for a later time, such as
 * Razorpay's delivery for its 5 seconds, isn't waited for.
 */
export async function eventsHaveRun(): Promise<void> {
  await eventually(async () => {
    const counts = await redisClient()
      .multi()
      .llen(`${EVENTS_QUEUE}:wait`)
      .zcard(`${EVENTS_QUEUE}:prioritized`)
      .llen(`${EVENTS_QUEUE}:active`)
      .exec()
    return counts?.every(([, count]) => count === 0) ?? false
  })
}
