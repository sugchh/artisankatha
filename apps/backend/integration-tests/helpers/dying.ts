import { overrideLongestRun } from "../../src/lib/lease"
import { redisClient } from "../../src/lib/redis"

// A backend that dies in the middle of a run, as a kill or a power cut ends it: one call of the run is
// never answered, so nothing after it happens and nothing is undone. What it had asked of Postgres and
// not yet saved is gone, and its locks run out.

/** What a case dies in: the suite's HTTP client, and its own connection to the database. */
export type Backend = Readonly<{
  api: { defaults: { signal?: unknown } }
  database: Readonly<{ raw: (sql: string) => Promise<unknown> }>
}>

type Calls = Record<string, (...asked: unknown[]) => Promise<unknown>>

/** The connection of a run that died in a transaction, which Postgres rolls back. */
const DROPPED = `select pg_terminate_backend(pid) from pg_stat_activity
  where datname = current_database() and state like 'idle in transaction%'`

/** The calls that were never answered, each with what ends it. */
const dead: (() => void)[] = []

/**
 * Ends every run that died, once a suite is over: a call that nobody answers would keep the connection it
 * holds, and the suite's server with it.
 */
export async function buryTheDead(): Promise<void> {
  for (const end of dead.splice(0)) end()
  await new Promise((resolve) => setTimeout(resolve, 1_000))
}

/**
 * Has the backend die at the next call of this method: before it, or once it is done. `run` starts what
 * dies, and the answer is that it has, with its locks gone, so that the next run finds what it left.
 */
export async function diesAt(
  { api, database }: Backend,
  [service, method]: readonly [service: object, method: string],
  when: "before" | "after",
  run: () => Promise<unknown>
): Promise<void> {
  // A run that hangs is given up after some minutes, and what waited for it is undone. A dead one isn't.
  overrideLongestRun(24 * 3_600_000)
  const calls = service as Calls
  const call = calls[method]!.bind(service)
  let over: () => void = () => {}
  const died = new Promise<void>((resolve) => (over = resolve))
  const spy = jest.spyOn(calls, method).mockImplementationOnce(async (...asked) => {
    if (when === "after") await call(...asked)
    over()
    return new Promise((_, reject) => dead.push(() => reject(new Error("the backend died"))))
  })
  const requests = new AbortController()
  api.defaults.signal = requests.signal
  const first = await Promise.race([died.then(() => null), run().then((answer) => ({ answer }))])
  delete api.defaults.signal
  spy.mockRestore()
  if (first) throw new Error(`the run ended before ${method}: ${JSON.stringify(first.answer)}`)
  // What the run had begun beside this call is over by then.
  await new Promise((resolve) => setTimeout(resolve, 500))
  await database.raw(DROPPED)
  // Whoever pressed gets no answer. Left open, the request would keep the suite's server from ending.
  requests.abort()
  // Its locks, and the events of a workflow that never ended, which Medusa's bus lets go of in time.
  const left = await Promise.all(
    ["medusa_lock:*", "staging:*"].map((key) => redisClient().keys(key))
  )
  if (left.flat().length > 0) await redisClient().del(...left.flat())
}

/**
 * Has the store lose the answer to the next call of this method: it is done, and whoever made it hears
 * that the connection broke. The function puts the method back.
 */
export function losesTheAnswer(service: object, method: string): () => void {
  const calls = service as Calls
  const call = calls[method]!.bind(service)
  const spy = jest.spyOn(calls, method).mockImplementationOnce(async (...asked) => {
    await call(...asked)
    throw new Error("Connection terminated unexpectedly")
  })
  return () => spy.mockRestore()
}
