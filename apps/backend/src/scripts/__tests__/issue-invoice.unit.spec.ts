import { formatFullDate } from "@artisankatha/shared"

import { issuedLine, orderNumberOf } from "../issue-invoice"

// The operator names the order as Admin has its number, without the #, or as the shopper's pages and
// emails print it, AK-1042 (ADR 0163). Anything else is refused with how to run the script, before
// the store is read.

describe("orderNumberOf", () => {
  it("takes one order's number", () => {
    expect(orderNumberOf(["1042"])).toBe(1042)
    expect(orderNumberOf(["1"])).toBe(1)
  })

  it("takes the number as an email prints it", () => {
    expect(orderNumberOf(["AK-1042"])).toBe(1042)
  })

  it("refuses no number, two numbers, a #, an order's id, a zero or a fraction, and says how to run it", () => {
    for (const given of [
      [],
      ["1042", "1043"],
      ["#1042"],
      ["order_01K"],
      ["0"],
      ["0042"],
      ["10.5"],
      ["AK/26-27/000123"],
    ]) {
      expect(() => orderNumberOf(given)).toThrow(
        /issue-invoice takes one order's number, such as 1042 or AK-1042: npx medusa exec \.\/src\/scripts\/issue-invoice\.ts <order number>/
      )
    }
  })
})

// The store's own: the workflow engine hands the issue time back as text, and a Date read from
// that text gave "Invalid time value" until the line read it either way (lesson 125's real run).
describe("issuedLine", () => {
  it("names the number and the day in IST, from the time as the workflow hands it back or as a Date", () => {
    const invoice = { number: "AK/26-27/000123", issued_at: "2026-10-04T19:00:00.000Z" }
    // 19:00 UTC on 4 October is 00:30 IST on 5 October.
    const line = `issue-invoice #1042: AK/26-27/000123, issued on ${formatFullDate("2026-10-05")}`
    expect(issuedLine(1042, invoice)).toBe(line)
    expect(issuedLine(1042, { ...invoice, issued_at: new Date(invoice.issued_at) })).toBe(line)
  })
})
