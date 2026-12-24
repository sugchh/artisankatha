import { assertHeld, isGivenUp, untilItsEnd } from "../lease"

// How long a run holds a lock (ADR 0167): it ends, whatever it waits for, and what was given up does
// nothing more once it can go on.

beforeEach(() => void jest.useFakeTimers())
afterEach(() => void jest.useRealTimers())

/** A run that waits for an answer, and then sends. */
function waiting() {
  let answer: () => void = () => {}
  const sent: string[] = []
  const run = async () => {
    await new Promise<void>((done) => (answer = done))
    assertHeld()
    sent.push("sent")
  }
  return { run, sent, answer: () => answer() }
}
const settle = () => jest.advanceTimersByTimeAsync(0)

it("ends a run that waits for ever after 5 minutes, and one that comes back after that sends nothing", async () => {
  const { run, sent, answer } = waiting()
  const heard = untilItsEnd(run).catch((error: unknown) => error)
  await jest.advanceTimersByTimeAsync(5 * 60_000)
  expect(isGivenUp(await heard)).toBe(true)
  answer()
  await settle()
  expect(sent).toEqual([])
})

it("lets a run finish that has its answer in time, and passes on what it says or throws", async () => {
  const { run, sent, answer } = waiting()
  const heard = untilItsEnd(run)
  await jest.advanceTimersByTimeAsync(4 * 60_000)
  answer()
  await heard
  expect(sent).toEqual(["sent"])
  expect(await untilItsEnd(async () => "said")).toBe("said")
  await expect(untilItsEnd(() => Promise.reject(new Error("no")))).rejects.toThrow("no")
})

it("holds for a run inside another: what the outer one gave up sends nothing, and an outer one may take longer", async () => {
  const inner = waiting()
  const outer = untilItsEnd(() => untilItsEnd(inner.run, { longestMs: 3_000 }), {
    longestMs: 1_000,
  })
  const heard = outer.catch((error: unknown) => error)
  await jest.advanceTimersByTimeAsync(1_000)
  expect(isGivenUp(await heard)).toBe(true)
  inner.answer()
  await settle()
  expect(inner.sent).toEqual([])

  const job = untilItsEnd(
    async () => {
      const given = untilItsEnd(waiting().run, { longestMs: 1_000 })
      const why = await given.catch((error: unknown) => error)
      assertHeld()
      return isGivenUp(why)
    },
    { longestMs: 5_000 }
  )
  await jest.advanceTimersByTimeAsync(1_000)
  expect(await job).toBe(true)
})

it("sends nothing once Redis says that the lock is another's", async () => {
  const lost = new AbortController()
  const { run, sent, answer } = waiting()
  const heard = untilItsEnd(run, { signal: lost.signal }).catch((error: unknown) => error)
  await settle()
  lost.abort()
  answer()
  expect(isGivenUp(await heard)).toBe(true)
  expect(sent).toEqual([])
})

it("asks nothing of code that runs under no lock", () => {
  expect(() => assertHeld()).not.toThrow()
})
