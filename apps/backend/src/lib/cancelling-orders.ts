import { assertHeld } from "./lease"
import { redisClient } from "./redis"

// The Cancel orders that are under way (ADR 0170), each with who pressed it. The press keeps a note of
// itself in Redis from before the money moves until the order is cancelled, so a note that is still
// there once the press is over is of one whose backend died. The follow-up job finishes that one. Until
// then the order's pieces can be free and its money gone while it still stands, so Create shipment
// refuses it, and the job says and sends nothing else about it.

const KEY = "cancelling-orders"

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
