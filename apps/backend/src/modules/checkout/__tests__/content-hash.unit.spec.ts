import { contentHashOf, type ContentHashInput } from "../content-hash"

// The seam is the pure function: a bag's contents in, one hash out. It must
// be blind to the order of the lines and sensitive to everything else a
// payment is for (04 D.5).

const bag: ContentHashInput = {
  lines: [
    { variant_id: "variant_saree", quantity: 1 },
    { variant_id: "variant_basket", quantity: 2 },
  ],
  amount_paise: 445_000,
  postal_code: "700029",
  province: "in-wb",
  provider: "razorpay",
}

describe("contentHashOf", () => {
  it("is a sha256 hex digest that does not depend on the order of the lines", () => {
    const hash = contentHashOf(bag)
    expect(hash).toMatch(/^[0-9a-f]{64}$/)
    expect(contentHashOf({ ...bag, lines: [...bag.lines].reverse() })).toBe(hash)
  })

  it("changes with a line, a quantity, the amount, the PIN, the state or the payment method", () => {
    const hash = contentHashOf(bag)
    const changed: ContentHashInput[] = [
      { ...bag, lines: [bag.lines[0]!] },
      { ...bag, lines: [bag.lines[0]!, { variant_id: "variant_basket", quantity: 3 }] },
      { ...bag, amount_paise: 445_001 },
      { ...bag, postal_code: "700030" },
      { ...bag, province: "in-as" },
      { ...bag, provider: "cod" },
    ]
    for (const input of changed) expect(contentHashOf(input)).not.toBe(hash)
    expect(new Set(changed.map(contentHashOf)).size).toBe(changed.length)
  })
})
