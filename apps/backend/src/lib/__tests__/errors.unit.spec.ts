import { MedusaError } from "@medusajs/framework/utils"

import { causeOf } from "../errors"

// A failure's log line gives an error's own words only when the store or Medusa wrote them as a
// MedusaError. A database error's message holds its query and the values bound to it, so it gives
// only its name and code (ADR 0144).

describe("causeOf", () => {
  it("gives a MedusaError's message, and a workflow's plain copy of one", () => {
    const refused = new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "The credit note would take back ₹402 more than its invoice has left"
    )
    expect(causeOf(refused)).toBe(
      "The credit note would take back ₹402 more than its invoice has left"
    )
    expect(causeOf({ ...refused, message: refused.message, name: refused.name })).toBe(
      "The credit note would take back ₹402 more than its invoice has left"
    )
  })

  it("gives only the name and code of any other error, never its message", () => {
    const timedOut = Object.assign(
      new Error(
        `insert into "tax_document" ("buyer") values ('{"name":"Asha Sen","phone":"+919876543210"}') - canceling statement due to statement timeout`
      ),
      { name: "DriverException", code: "57014" }
    )
    expect(causeOf(timedOut)).toBe("DriverException 57014")
    expect(causeOf({ ...timedOut, message: timedOut.message, name: timedOut.name })).toBe(
      "DriverException 57014"
    )
    expect(causeOf(new TypeError("fetch failed"))).toBe("TypeError")
  })

  it("gives no words for what isn't an error", () => {
    expect(causeOf("Asha Sen, 12 Lake Road")).toBe("unknown error")
    expect(causeOf(null)).toBe("unknown error")
    expect(causeOf({})).toBe("unknown error")
  })
})
