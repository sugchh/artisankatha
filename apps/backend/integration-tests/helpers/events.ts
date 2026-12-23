import { isDeepStrictEqual } from "node:util"

import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"

import { redisClient } from "../../src/lib/redis"
import { eventually } from "./ses"

// Medusa's event bus as the HTTP tests read it, in this Jest worker's Redis database (ADR 0164). A
// workflow's events wait in a group of its own, and Medusa queues them once it has ended, without
// the call that ran it waiting for that: a busy machine answers first.

/** The queue Medusa's event bus keeps in Redis, as the first part of each of its keys. */
export const EVENTS_QUEUE = "RedisEventBusService:events-queue"

/** How many events Redis holds: ready to run, taken by a backend, and kept for a later time. */
export async function eventsInRedis(): Promise<
  Readonly<{ ready: number; taken: number; later: number }>
> {
  const counts = await redisClient()
    .multi()
    .llen(`${EVENTS_QUEUE}:wait`)
    .zcard(`${EVENTS_QUEUE}:prioritized`)
    .llen(`${EVENTS_QUEUE}:active`)
    .zcard(`${EVENTS_QUEUE}:delayed`)
    .exec()
  const [waiting, prioritized, taken, later] = counts!.map(([, count]) => Number(count))
  return { ready: waiting! + prioritized!, taken: taken!, later: later! }
}

/**
 * Waits until every event emitted so far has run. One that Redis keeps for a later time, such as
 * Razorpay's delivery for its 5 seconds or a failed one for its next try, isn't waited for.
 */
export async function eventsHaveRun(): Promise<void> {
  await eventually(async () => {
    // A group goes after its events are in the queue, so it is read first.
    const groups = await redisClient().keys("staging:*")
    const { ready, taken } = await eventsInRedis()
    return groups.length + ready + taken === 0
  })
}

/** An event that waits in Redis, as BullMQ keeps it: its data, and its wait in ms. */
type WaitingEvent = Readonly<{
  name: string
  data: Readonly<{ data: unknown }>
  delay: number
  promote: () => Promise<void>
  remove: () => Promise<void>
}>

/** The queue, which Medusa's bus keeps to itself: nothing else names what waits or ends a wait. */
const queueOf = (container: MedusaContainer) =>
  (
    container.resolve(Modules.EVENT_BUS) as unknown as {
      queue_: {
        getDelayed: () => Promise<WaitingEvent[]>
        getJobs: (states: ("waiting" | "prioritized")[]) => Promise<WaitingEvent[]>
      }
    }
  ).queue_

/** The data of each event of this name that is ready in Redis for a backend to take. */
export async function readyEvents(container: MedusaContainer, event: string): Promise<unknown[]> {
  const ready = await queueOf(container).getJobs(["waiting", "prioritized"])
  return ready.flatMap(({ name, data }) => (name === event ? [data.data] : []))
}

/**
 * Runs now each event of this name that Redis keeps for a later time, such as Razorpay's delivery for
 * its 5 seconds, and waits until every event has run.
 */
export async function runLaterNow(container: MedusaContainer, event: string): Promise<void> {
  const later = (await queueOf(container).getDelayed()).filter(({ name }) => name === event)
  if (later.length === 0) throw new Error(`no ${event} waits in Redis`)
  for (const one of later) await one.promote()
  await eventsHaveRun()
}

/**
 * Loses each event of this name that Redis keeps for a later time: what a case does next must not
 * race one that would run by itself in a moment.
 */
export async function forgetLater(container: MedusaContainer, event: string): Promise<void> {
  for (const one of await queueOf(container).getDelayed()) {
    if (one.name === event) await one.remove()
  }
}

/**
 * Waits until an event with this data has failed and waits for its next try, then runs that try now.
 * The wait it was given, in ms.
 */
export async function tryAgainNow(
  container: MedusaContainer,
  event: string,
  data: Readonly<Record<string, unknown>>
): Promise<number> {
  let waiting: WaitingEvent | undefined
  await eventually(async () => {
    waiting = (await queueOf(container).getDelayed()).find(
      (one) => one.name === event && isDeepStrictEqual(one.data.data, data)
    )
    return waiting !== undefined
  })
  const { delay } = waiting!
  await waiting!.promote()
  return delay
}

/** What Medusa's Redis bus does with the events a workflow emits, which wait in a group of its own. */
type EventGroups = {
  releaseGroupedEvents: (group: string) => Promise<void>
  clearGroupedEvents: (group: string, options: { eventNames: string[] }) => Promise<void>
}

/**
 * Loses every event of these names from now on, as a backend loses them that dies once an order is
 * saved and before its workflow ends: what they tell of has happened, and Redis never hears of it.
 * Until the returned function is called.
 */
export function loseEvents(container: MedusaContainer, ...names: string[]): () => void {
  const bus = container.resolve(Modules.EVENT_BUS) as unknown as EventGroups
  const release = bus.releaseGroupedEvents.bind(bus)
  const lost = jest.spyOn(bus, "releaseGroupedEvents").mockImplementation(async (group) => {
    await bus.clearGroupedEvents(group, { eventNames: names })
    await release(group)
  })
  return () => lost.mockRestore()
}
