import { randomUUID } from "node:crypto"

import {
  RATE_LIMITS,
  checkRateLimit,
  rateLimitKey,
  redisCounter,
  type RateLimitScope,
} from "../../src/lib/rate-limit"
import { redisClient } from "../../src/lib/redis"

// The rate limiter against the real Redis (ADR 0091): every row of the table,
// the key it writes and the window it leaves behind. The seam is the Redis
// counter; the routes that attach each row prove the HTTP path in their own
// suites (Register in account-register.spec.ts now). The old file comes
// whole. Subjects are fresh per run, so the Compose Redis needs no cleaning.

const scopes = Object.keys(RATE_LIMITS) as RateLimitScope[]

describe("rate limiter on Redis", () => {
  const redis = redisClient()
  const counter = redisCounter(redis)

  afterAll(async () => {
    await redis.quit()
  })

  it.each(scopes)(
    "%s allows the row's limit in its window, refuses the next hit with the seconds left, and keeps every other subject in its own bucket",
    async (scope) => {
      const { limit, windowMs } = RATE_LIMITS[scope]
      const subject = `203.0.113.${randomUUID()}`
      const other = `198.51.100.${randomUUID()}`

      for (let hit = 1; hit <= limit; hit += 1) {
        expect(await checkRateLimit(counter, scope, subject)).toEqual({ allowed: true })
      }

      const refused = await checkRateLimit(counter, scope, subject)
      expect(refused.allowed).toBe(false)
      if (refused.allowed) return
      expect(refused.retryAfterSeconds).toBeGreaterThan(0)
      expect(refused.retryAfterSeconds).toBeLessThanOrEqual(windowMs / 1000)

      expect(await checkRateLimit(counter, scope, other)).toEqual({ allowed: true })
    }
  )

  it("keeps one counter per scope and subject under rl:<scope>:<sha256>, with the window as its expiry and no subject in the clear", async () => {
    const subject = `203.0.113.${randomUUID()}`

    await checkRateLimit(counter, "pincode_lookup:ip", subject)
    await checkRateLimit(counter, "pincode_lookup:ip", subject)
    await checkRateLimit(counter, "payment_attempt_confirm:ip", subject)

    const key = rateLimitKey("pincode_lookup:ip", subject)
    expect(key).toMatch(/^rl:pincode_lookup:ip:[0-9a-f]{64}$/)
    expect(await redis.get(key)).toBe("2")
    expect(await redis.get(rateLimitKey("payment_attempt_confirm:ip", subject))).toBe("1")

    const ttl = await redis.pttl(key)
    expect(ttl).toBeGreaterThan(RATE_LIMITS["pincode_lookup:ip"].windowMs - 5_000)
    expect(ttl).toBeLessThanOrEqual(RATE_LIMITS["pincode_lookup:ip"].windowMs)

    expect(await redis.keys(`*${subject}*`)).toEqual([])
  })

  it("keeps the first hit's expiry through the window and opens a new window once it ends", async () => {
    const subject = `203.0.113.${randomUUID()}`
    const key = rateLimitKey("pincode_lookup:ip", subject)
    const { limit } = RATE_LIMITS["pincode_lookup:ip"]

    await checkRateLimit(counter, "pincode_lookup:ip", subject)
    const opened = await redis.pttl(key)
    for (let hit = 1; hit < limit; hit += 1) {
      await checkRateLimit(counter, "pincode_lookup:ip", subject)
    }
    expect(await redis.pttl(key)).toBeLessThanOrEqual(opened)
    expect(await checkRateLimit(counter, "pincode_lookup:ip", subject)).toMatchObject({
      allowed: false,
    })

    // The window ends: the same as waiting a minute, without the minute.
    await redis.pexpire(key, 20)
    await new Promise((resolve) => setTimeout(resolve, 60))

    expect(await checkRateLimit(counter, "pincode_lookup:ip", subject)).toEqual({ allowed: true })
    expect(await redis.get(key)).toBe("1")
  })
})
