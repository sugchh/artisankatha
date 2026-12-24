import { assertHeld } from "./lease"
import { redisClient } from "./redis"

// The Cancel orders that are under way (ADR 0170), each with who pressed it. The press keeps a note of
// itself in Redis from before the money moves until the order is cancelled, so a note that is still
// there once the press is over is of one whose backend died. The follow-up job finishes that one. Until
// then the order's pieces can be free and its money gone while it still stands, so Create shipment
// refuses it, and the job says and sends nothing else about it.
//
// Beside them are the orders whose refunds a run was working on when it was given up (lib/lease.ts). A
// write that it had begun can still come through after the next run, so the job looks at each once more.

const KEY = "cancelling-orders"
const GIVEN_UP = "refunds-given-up"

export type Cancelling = Readonly<{ order_id: string; by: string }>

export async function readCancelling(): Promise<readonly Cancelling[]> {
  const cancelling = await redisClient().hgetall(KEY)
  return Object.entries(cancelling).map(([order_id, by]) => ({ order_id, by }))
}

export async function isCancelling(orderId: string): Promise<boolean> {
  return (await redisClient().hexists(KEY, orderId)) === 1
}

export async function noteCancelling({ order_id, by }: Cancelling): Promise<void> {
  assertHeld()
  await redisClient().hset(KEY, order_id, by)
}

/** The run that has the order in hand alone says that it is over (lease.ts). */
export async function forgetCancelling(orderId: string): Promise<void> {
  assertHeld()
  await redisClient().hdel(KEY, orderId)
}

/** Said by the run itself, or by whoever waited for it, so it asks for no lock. */
export async function noteGivenUp(orderId: string): Promise<void> {
  await redisClient().sadd(GIVEN_UP, orderId)
}

export const readGivenUp = (): Promise<readonly string[]> => redisClient().smembers(GIVEN_UP)

export async function forgetGivenUp(orderId: string): Promise<void> {
  await redisClient().srem(GIVEN_UP, orderId)
}
