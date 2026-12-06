import { describe, expect, it } from "vitest"

import { ERROR_CODES, customerMessage, errorCodeOf, isErrorCode, type ErrorCode } from "./errors"

// The cases of the old errors.test.ts that the stock refusal's codes meet, at the old file's path,
// and one case of the store's own. The rest of that file comes with each code's lesson: Register,
// Sign in, the payment hold, the reasons cash on delivery is refused, the Blog and the reviews.
describe("error codes", () => {
  it("recognises the table's own codes, and not a name every object has", () => {
    expect(isErrorCode("insufficient_inventory")).toBe(true)
    expect(isErrorCode("toString")).toBe(false)
    expect(isErrorCode(42)).toBe(false)
  })

  it("keeps internal service names out of the customer copy", () => {
    for (const code of Object.keys(ERROR_CODES) as (keyof typeof ERROR_CODES)[]) {
      expect(customerMessage(code)).not.toMatch(
        /medusa|razorpay|shiprocket|\bses\b|turnstile|redis/i
      )
    }
  })

  it("reads a refusal's code back from its status and its copy, which is all the SDK's error keeps", () => {
    for (const code of Object.keys(ERROR_CODES) as ErrorCode[]) {
      expect(errorCodeOf(ERROR_CODES[code].status, customerMessage(code))).toBe(code)
    }
    expect(errorCodeOf(400, customerMessage("insufficient_inventory"))).toBe(
      "insufficient_inventory"
    )
    // Medusa's own wording for a refusal outside the convention names no code.
    expect(errorCodeOf(400, "Some variant does not have the required inventory")).toBeUndefined()
    // The copy under another status is not that code's answer.
    expect(errorCodeOf(409, customerMessage("insufficient_inventory"))).toBeUndefined()
  })
})
