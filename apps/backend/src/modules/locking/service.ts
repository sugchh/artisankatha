import type { Context, ILockingProvider } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import lockingRedis from "@medusajs/medusa/locking-redis"

import { untilItsEnd } from "../../lib/lease"
import { LOCK_HELD } from "../../lib/locks"

// The store's locks (ADR 0167). Medusa's Redis provider does the work: the lease, its renewal while
// a job runs, and the release. Asked for several keys, it takes each as it comes free and keeps it
// while it waits for the others, so two orders for the same two pieces could hold one each until
// both gave up, and then the piece an order had got stayed locked for a minute more. This provider
// asks Medusa's for one key at a time, in one order for every caller, Medusa's own steps included:
// whoever has a key only ever waits for a later one, so two callers never wait for each other. It
// calls what every locking provider offers, so an upgrade can change how Medusa's works inside, but
// for three things copied from there: the connection and the keys' names that `heldBy` reads, and the
// two waits below. Look at those when Medusa is upgraded.

type Keys = Parameters<ILockingProvider["execute"]>[0]
type ExecuteArgs = Parameters<ILockingProvider["execute"]>[2]
type AcquireArgs = Parameters<ILockingProvider["acquire"]>[1]
type ReleaseArgs = Parameters<ILockingProvider["release"]>[1]

/** What the loader of Medusa's provider puts in the container: its connection, and what its keys start with. */
type Container = Readonly<{
  redisClient: { mget(names: string[]): Promise<(string | null)[]> }
  prefix: string
}>

type RedisLocks = ILockingProvider & { shutdown(): Promise<void> }
const RedisLockingProvider = lockingRedis.services[0] as new (
  container: Container,
  options: object
) => RedisLocks

// How long Medusa's provider waits for a lock when the caller names no time, and the least it waits.
const WAIT_S = 5
const LEAST_WAIT_S = 1

/** What Medusa's provider throws when a wait runs out. */
const timedOut = () => new MedusaError(MedusaError.Types.CONFLICT, LOCK_HELD)

/** Each key once, in the one order every caller takes them in. */
const inOrder = (keys: Keys): string[] => [...new Set([keys].flat())].sort()

export default class InTurnLockingProvider implements ILockingProvider {
  static identifier = "in-turn"

  private readonly locks: RedisLocks

  constructor(
    private readonly container: Container,
    options: object
  ) {
    this.locks = new RedisLockingProvider(container, options)
  }

  /**
   * Runs `job` while holding every key: Medusa's `execute` on the first, whose job is its `execute`
   * on the next, and so on. So a key is renewed while the caller waits for a later one, and a wait
   * that runs out gives back what it had got. A job that takes too long is given up (lib/lease.ts),
   * after `longestMs` when the caller names it.
   */
  async execute<T>(
    keys: Keys,
    job: (signal?: AbortSignal) => Promise<T>,
    args?: ExecuteArgs,
    context?: Context
  ): Promise<T> {
    const inTurn = inOrder(keys)
    // Every run ends, for whoever takes a lock: Medusa's provider renews one while its job goes on.
    const { longestMs } = (args ?? {}) as Readonly<{ longestMs?: number }>
    const run = (signal?: AbortSignal) =>
      untilItsEnd(() => job(signal), {
        ...(signal && { signal }),
        ...(longestMs !== undefined && { longestMs }),
      })
    if (inTurn.length < 2) return this.locks.execute(inTurn, run, args, context)

    // One wait for the whole request. Each key gets what is left of it, but Medusa's provider never
    // waits less than a second, so the end of the wait is kept here too.
    const waitMs = Math.max(args?.timeout ?? WAIT_S, LEAST_WAIT_S) * 1000
    const askedAt = performance.now()
    let gaveUp = false
    let timer: NodeJS.Timeout | undefined
    const givingUp = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        gaveUp = true
        reject(timedOut())
      }, waitMs)
    })

    // The job hears of any key that is lost, as it does from Medusa's provider.
    const take = async (index: number, signals: AbortSignal[]): Promise<T> => {
      if (gaveUp) throw timedOut()
      if (index === inTurn.length) {
        clearTimeout(timer)
        return run(AbortSignal.any(signals))
      }
      return this.locks.execute(
        inTurn[index]!,
        (signal) => take(index + 1, signal ? [...signals, signal] : signals),
        { ...args, timeout: (waitMs - (performance.now() - askedAt)) / 1000 },
        context
      )
    }
    try {
      return await Promise.race([take(0, []), givingUp])
    } finally {
      clearTimeout(timer)
    }
  }

  /**
   * Takes every key or none: one that is busy refuses the request, and the keys it had got go back.
   * An owner keeps those it held before it asked.
   */
  async acquire(keys: Keys, args?: AcquireArgs, context?: Context): Promise<void> {
    const inTurn = inOrder(keys)
    const before = inTurn.length < 2 ? [] : await this.heldBy(args?.ownerId, inTurn)
    const got: string[] = []
    try {
      for (const key of inTurn) {
        await this.locks.acquire(key, args, context)
        if (!before.includes(key)) got.push(key)
      }
    } catch (error) {
      await this.locks.release(got, args, context)
      throw error
    }
  }

  release(keys: Keys, args?: ReleaseArgs, context?: Context): Promise<boolean> {
    return this.locks.release(keys, args, context)
  }

  releaseAll(args?: ReleaseArgs, context?: Context): Promise<void> {
    return this.locks.releaseAll(args, context)
  }

  shutdown(): Promise<void> {
    return this.locks.shutdown()
  }

  /** The keys an owner holds already. A caller that names no owner can't take a key again, so none. */
  private async heldBy(ownerId: string | null | undefined, keys: string[]): Promise<string[]> {
    if (!ownerId || ownerId === "*") return []
    const { redisClient, prefix } = this.container
    const owners = await redisClient.mget(keys.map((key) => prefix + key))
    return keys.filter((_, index) => owners[index] === ownerId)
  }
}
