import { RAZORPAY, paise } from "@artisankatha/shared"

import { inWords, noteDoubts, refuseUnmeant, type Doubt } from "../refund-meant"

/** Redis's sets, as the module writes and reads them. */
const mockSets = new Map<string, Set<string>>()
jest.mock("../redis", () => ({
  redisClient: () => ({
    smembers: async (key: string) => [...(mockSets.get(key) ?? [])],
    multi: () => {
      const writes: (() => void)[] = []
      const chain = {
        sadd: (key: string, ...members: string[]) => {
          writes.push(() => mockSets.set(key, new Set([...(mockSets.get(key) ?? []), ...members])))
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
  beforeEach(() => mockSets.clear())

  /** What a press reads, or that it goes. */
  const press = (reason: string | undefined, ...doubts: Doubt[]) =>
    refuseUnmeant(payment, paise(50_000), reason, doubts).then(
      () => "goes",
      (error: Error) => error.message
    )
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
