import { access, mkdir, rm, utimes, writeFile } from "node:fs/promises"
import path from "node:path"

import { PRIVATE_FOLDER, clearPrivateFiles } from "../private-files"

// Admin's exports go once their hour is over, though nobody asks for them (ADR 0214): the backend
// looks as it starts, and every five minutes from then on.

const MINUTE_MS = 60_000
const made: string[] = []

/** Writes a file of the folder as it was left some minutes ago: whether it is still there. */
async function leftMinutesAgo(name: string, minutes: number) {
  const file = path.join(PRIVATE_FOLDER, name)
  await mkdir(PRIVATE_FOLDER, { recursive: true })
  await writeFile(file, "Order_ID")
  made.push(file)
  const at = new Date(Date.now() - minutes * MINUTE_MS)
  await utimes(file, at, at)
  return () =>
    access(file).then(
      () => true,
      () => false
    )
}

/** Waits for the disk, 5 seconds at the most. */
async function until(check: () => Promise<boolean>) {
  for (let tries = 0; !(await check()); tries += 1) {
    if (tries > 500) throw new Error("waited too long")
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

describe("clearPrivateFiles", () => {
  beforeEach(() => jest.useFakeTimers({ doNotFake: ["setTimeout", "setImmediate", "nextTick"] }))
  afterEach(async () => {
    jest.useRealTimers()
    for (const file of made) await rm(file, { force: true })
  })

  it("deletes at once what a stopped backend left, and later what grew old while it ran", async () => {
    const old = await leftMinutesAgo("private-1-order-exports.csv", 61)
    const younger = await leftMinutesAgo("private-2-order-exports.csv", 57)
    const anothers = await leftMinutesAgo("notes.txt", 61)

    clearPrivateFiles()
    await until(async () => !(await old()))
    expect(await younger()).toBe(true)

    jest.advanceTimersByTime(5 * MINUTE_MS)
    await until(async () => !(await younger()))
    expect(await anothers()).toBe(true)
  })
})
