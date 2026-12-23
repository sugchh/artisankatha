import { redisClient } from "./redis"

/** How long a thing that was told stays told: one that is still there a day later is told again. */
const TOLD_FOR_S = 24 * 60 * 60

/**
 * Whether the operator hasn't been told of this in the last day, and from now on has. Razorpay sends
 * two or three events of one payment, and each has the store look, so the same payment would be told
 * again and again within a minute, and Sentry takes 12 of a kind in an hour (sentry.ts). It is kept in
 * Redis: one that was emptied, or that can't be asked, costs a second report and never a lost one.
 */
export async function notToldYet(what: string): Promise<boolean> {
  const kept = redisClient().set(`told:${what}`, "1", "EX", TOLD_FOR_S, "NX")
  return (await kept.catch(() => "OK")) === "OK"
}
