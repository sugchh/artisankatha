import { emptyWorkerRedis } from "./helpers/worker-redis"

// Each test file on Postgres and Redis starts with its worker's Redis database empty (ADR 0164).
// Jest runs this file's hook before any hook of the test file's own.
beforeAll(() => emptyWorkerRedis(process.env.REDIS_URL))
