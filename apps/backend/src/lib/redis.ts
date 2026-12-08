import { MedusaError } from "@medusajs/framework/utils"
import Redis from "ioredis"

import { config } from "../config/env"

// The backend's one Redis client outside Medusa's own modules, for the limits on tries (ADR
// 0091). It uses the REDIS_URL that Medusa's sessions use. Medusa registers no Redis connection
// a route can borrow, so this module opens one on first use, and every caller shares it. A build
// loads no middleware, so it never gets here.
let client: Redis | undefined

// With Redis down, a try is refused within a few seconds, not after ioredis's 20 retries.
const FAIL_FAST = { maxRetriesPerRequest: 1, connectTimeout: 2_000, commandTimeout: 2_000 }

export function redisClient(): Redis {
  if (config.phase !== "run") {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      "Redis isn't opened during medusa build"
    )
  }
  client ??= new Redis(config.redisUrl, FAIL_FAST)
  return client
}
