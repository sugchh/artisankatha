import { describe, expect, it } from "vitest"

import { BUSINESS, whatsAppHref } from "./business"

// The old store's case of its business.test.ts for the one part of the record that the store's
// search shows. The rest of the file comes with the pages that show the rest (slice 46).

describe("whatsAppHref", () => {
  it("links to wa.me with the number's digits alone", () => {
    expect(whatsAppHref("+91 98765 43210")).toBe("https://wa.me/919876543210")
    expect(whatsAppHref(BUSINESS.support.whatsapp)).toBe("https://wa.me/917477793196")
  })
})
