import { RAZORPAY, paise } from "@artisankatha/shared"

import { now, overrideClock } from "../clock"
import { RefundUnmeant, inWords, noteDoubts, refuseUnmeant, type Doubt } from "../refund-meant"

/** Redis's hashes, as the module writes and reads them. */
const mockHashes = new Map<string, Record<string, string>>()
jest.mock("../redis", () => ({
  redisClient: () => ({
    hgetall: async (key: string) => ({ ...mockHashes.get(key) }),
    multi: () => {
      const writes: (() => void)[] = []
      const chain = {
        hsetnx: (key: string, field: string, value: string) => {
          writes.push(() => mockHashes.set(key, { [field]: value, ...mockHashes.get(key) }))
          return chain
        },
        pexpire: () => chain,
        exec: async () => void writes.forEach((write) => write()),
      }
      return chain
    },
  }),
}))

const late: Doubt = { rule: "late", reason: "It is late.", goOn: "If you mean it so late, press." }
const large: Doubt = { rule: "large", reason: "It is large.", goOn: "If you mean so much, press." }
const payment = { id: "pay_1", provider_id: RAZORPAY, captures: [{ amount: 1598 }], refunds: [] }
const REASON = "refr_1"

describe("refuseUnmeant", () => {
  let restoreClock: () => void = () => {}
  beforeAll(() => {
    // Each look at the clock is a second after the one before it.
    let at = Date.parse("2026-12-25T09:00:00Z")
    restoreClock = overrideClock(() => new Date((at += 1000)))
  })
  beforeEach(() => mockHashes.clear())
  afterAll(() => restoreClock())

  /** The refusal of a press that began at some time, or null when it goes. */
  const refusalOf = (began: Date, reason: string | undefined, doubts: readonly Doubt[]) =>
    refuseUnmeant(payment, paise(50_000), { reason, began }, doubts).then(
      () => null,
      (error: RefundUnmeant) => error
    )
  /** What a press reads, or that it goes. */
  const press = async (reason: string | undefined, ...doubts: Doubt[]) => {
    const refusal = await refusalOf(now(), reason, doubts)
    await refusal?.noted()
    return refusal?.message ?? "goes"
  }
  const both =
    "Nothing was sent. It is late. It is large. If you mean it all the same, choose a refund reason and press Refund again."

  it("lets a refund go that no rule has a doubt about", async () => {
    expect(await press(undefined)).toBe("goes")
  })

  it("says every doubt at the first press, one with a reason too, and lets the next with one go", async () => {
    expect(await press(REASON, late, large)).toBe(both)
    expect(await press(undefined, late, large)).toBe(both)
    expect(await press(REASON, late, large)).toBe("goes")
  })

  it("asks again when a rule has a doubt that the operator hasn't read of, and not when one has gone", async () => {
    await press(undefined, late)
    expect(await press(REASON, late, large)).toBe(both)
    expect(await press(REASON, large)).toBe("goes")
  })

  it("asks a press that was under way when another was asked, and a later one goes", async () => {
    const [first, second] = [now(), now()]
    const asked = await refusalOf(first, REASON, [late])
    await asked!.noted()
    expect((await refusalOf(second, REASON, [late]))!.message).toBe(asked!.message)
    expect(await press(REASON, late)).toBe("goes")
  })

  it("counts from the first time that the operator read of a doubt", async () => {
    await press(undefined, late)
    const again = now()
    await press(undefined, late)
    expect(await refusalOf(again, REASON, [late])).toBeNull()
  })

  it("asks again when nobody read the answer", async () => {
    await refusalOf(now(), REASON, [late])
    expect(await refusalOf(now(), REASON, [late])).toBeInstanceOf(RefundUnmeant)
  })

  it("takes what another refusal told the operator of for read", async () => {
    await noteDoubts(payment, paise(50_000), [late, large])
    expect(await press(REASON, late, large)).toBe("goes")
  })
})

describe("inWords", () => {
  it("lets one doubt say itself how to go on, and says of a refund by hand that nothing was written down", () => {
    expect(inWords([late], false)).toBe(
      "Nothing was sent. It is late. If you mean it so late, press."
    )
    expect(inWords([late, large], true)).toBe(
      "Nothing was written down. It is late. It is large. If you mean it all the same, choose a refund reason and press Refund again."
    )
  })
})
