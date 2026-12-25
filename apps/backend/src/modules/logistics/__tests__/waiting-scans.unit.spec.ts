import {
  WAITS_FOR_CHANGE,
  afterFailure,
  isDue,
  waitingScans,
  withScan,
  type WaitingScan,
} from "../waiting-scans"

// The courier's scans that wait on their shipment (ADR 0192): Shiprocket tells of each once.

const NOW = new Date("2026-10-06T06:00:00.000Z")
const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000)
const came = (label: string) => ({ label, timestamp: null, received: NOW.toISOString() })
const [picked] = withScan([], came("PICKED UP")) as [WaitingScan]

describe("a shipment's waiting scans", () => {
  it("are kept in the order that they came, each status once", () => {
    const both = withScan([picked], came("DELIVERED"))
    expect(both.map(({ label }) => label)).toEqual(["PICKED UP", "DELIVERED"])
    expect(withScan(both, { ...came("PICKED UP"), received: at(5).toISOString() })).toEqual(both)
  })

  it("have a status once for each AWB that it named, and read back with it (ADR 0207)", () => {
    const moved = withScan([picked], { ...came("PICKED UP"), awb: "700000000002" })
    expect(moved.map(({ awb, label }) => [awb, label])).toEqual([
      [undefined, "PICKED UP"],
      ["700000000002", "PICKED UP"],
    ])
    expect(withScan(moved, { ...came("PICKED UP"), awb: "700000000002" })).toEqual(moved)
    expect(waitingScans(moved)).toEqual(moved)
  })

  it("read as none when the row has none, or something else", () => {
    expect(waitingScans([picked])).toEqual([picked])
    for (const kept of [null, undefined, {}, [{ label: "PICKED UP" }]]) {
      expect(waitingScans(kept)).toEqual([])
    }
  })

  it("are due at once until one failed, and an hour after that", () => {
    expect(isDue(picked, NOW)).toBe(true)
    const failed = afterFailure(picked, undefined, NOW)!
    expect(failed).toMatchObject({ tries: 1, told: true })
    expect([55, 58, 300].map((minutes) => isDue(failed, at(minutes)))).toEqual([false, true, true])
  })

  it("wait for a change of the order as long as it is open, and are given up after 72 tries of another failure", () => {
    let scan: WaitingScan | null = picked
    for (let n = 0; n < 100; n += 1) scan = afterFailure(scan!, WAITS_FOR_CHANGE, NOW)
    expect(scan).toEqual({ ...picked, told: true })
    expect(isDue(scan!, NOW)).toBe(true)
    for (let n = 0; n < 71; n += 1) scan = afterFailure(scan!, undefined, NOW)
    expect(scan).toMatchObject({ tries: 71 })
    expect(afterFailure(scan!, undefined, NOW)).toBeNull()
  })
})
