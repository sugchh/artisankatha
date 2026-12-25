import { redisClient } from "./redis"

const DAY_S = 24 * 60 * 60

/**
 * Whether the operator hasn't been told of this in the last day, or in so many of them, and from now on
 * has. One that is still there after that is told again. Razorpay sends two or three events of one
 * payment, and each has the store look, so the same payment would be told again and again within a
 * minute, and Sentry hears only so much of a record in a day (sentry.ts). It is kept in Redis: one that was
 * emptied, or that can't be asked, costs a second report and never a lost one.
 */
export async function notToldYet(what: string, days = 1): Promise<boolean> {
  const kept = redisClient().set(`told:${what}`, "1", "EX", days * DAY_S, "NX")
  return (await kept.catch(() => "OK")) === "OK"
}
