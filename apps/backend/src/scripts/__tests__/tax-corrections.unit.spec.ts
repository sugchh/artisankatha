import { correctedLine, orderNumberOf } from "../tax-corrections"

// The operator names the order with --order and its number, as Admin has it, without the #, or as the
// shopper's pages and emails print it, AK-1042 (ADR 0163). Anything else is refused with how to run
// the script, before the store is read.

describe("orderNumberOf", () => {
  it("takes one order's number after --order", () => {
    expect(orderNumberOf(["--order", "1042"])).toBe(1042)
  })

  it("takes the number as an email prints it", () => {
    expect(orderNumberOf(["--order", "AK-1042"])).toBe(1042)
  })

  it("refuses no flag, no number, a second word, a #, an order's id, a zero or a fraction, and says how to run it", () => {
    for (const given of [
      [],
      ["1042"],
      ["--order"],
      ["--order", "1042", "1043"],
      ["--order", "#1042"],
      ["--order", "order_01K"],
      ["--order", "0"],
      ["--order", "10.5"],
      ["--order", "AKCN/26-27/00007"],
      ["--number", "1042"],
    ]) {
      expect(() => orderNumberOf(given)).toThrow(
        /tax-corrections takes one order's number, such as 1042 or AK-1042: npx medusa exec \.\/src\/scripts\/tax-corrections\.ts -- --order <order number>/
      )
    }
  })
})

describe("correctedLine", () => {
  it("says what the run changed, or that nothing was missing", () => {
    expect(
      correctedLine(1042, [
        { kind: "credit_note", ref: "ref_1", note: "AKCN/26-27/00007", issued: true },
        { kind: "credit_note", ref: "ret_1", note: null, issued: false },
      ])
    ).toBe(
      "tax-corrections #1042: credit note AKCN/26-27/00007 issued for ref_1; no credit note for ret_1: nothing left to credit"
    )
    expect(correctedLine(1042, [{ kind: "cancel_invoice", invoice: "AK/26-27/000003" }])).toBe(
      "tax-corrections #1042: invoice AK/26-27/000003 cancelled"
    )
    expect(correctedLine(1042, [])).toBe("tax-corrections #1042: nothing was missing")
  })
})
