import Redis from "ioredis"

// Each Jest worker has a Redis database of its own, from 2 up (setup.js, ADR 0028). An event that
// one file leaves waiting there would run in the next file on the worker, so each file starts with
// it empty (ADR 0164).

/**
 * Empties this Jest worker's own Redis database, and no other. An address of any other, such as
 * your own backend's (0), the browser tests' (1) or another worker's, is refused before anything
 * connects.
 */
export async function emptyWorkerRedis(address: string | undefined): Promise<void> {
  const own = `/${1 + Number(process.env.JEST_WORKER_ID ?? 1)}`
  const named = address && URL.canParse(address) ? new URL(address).pathname : "no address"
  if (!address || named !== own) {
    throw new Error(
      `not emptied: this worker's Redis database is ${own}, and REDIS_URL says ${named}`
    )
  }
  const redis = new Redis(address, { maxRetriesPerRequest: 1 })
  try {
    await redis.flushdb()
  } finally {
    redis.disconnect()
  }
}
