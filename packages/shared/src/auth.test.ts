import { describe, expect, it } from "vitest"

import { PASSWORD_PROBLEMS, normalizeEmail, passwordProblem } from "./auth"

describe("normalizeEmail", () => {
  it("trims and lowercases, so one address is one account", () => {
    expect(normalizeEmail("  Asha.Sen@Example.COM ")).toBe("asha.sen@example.com")
  })
})

describe("passwordProblem", () => {
  const email = "asha@example.com"

  it("takes 8 to 128 characters and refuses 7 and 129", () => {
    expect(passwordProblem("m7kq2wz", email)).toBe("too_short")
    expect(passwordProblem("m7kq2wzv", email)).toBeNull()
    expect(passwordProblem("m7kq2wzv".repeat(16), email)).toBeNull()
    expect(passwordProblem("m7kq2wzv".repeat(16) + "x", email)).toBe("too_long")
  })

  it("counts characters as the shopper types them, not UTF-16 units", () => {
    expect(passwordProblem("🧵🧵🧵🧵🧵🧵🧵", email)).toBe("too_short")
    expect(passwordProblem("🧵🧵🧵🧵🧵🧵🧵🧵", email)).toBeNull()
  })

  it("refuses a password from the common list, whatever its case", () => {
    expect(passwordProblem("password", email)).toBe("common")
    expect(passwordProblem("Iloveyou1", "someone@example.com")).toBe("common")
    expect(passwordProblem("12345678", email)).toBe("common")
  })

  it("refuses a password holding the email's local part once that is 4 or more characters", () => {
    expect(passwordProblem("weaving-asha-2026", "asha@example.com")).toBe("contains_email")
    expect(passwordProblem("weaving-ASHA-2026", "Asha@example.com")).toBe("contains_email")
    expect(passwordProblem("weaving-ash-2026", "ash@example.com")).toBeNull()
  })

  it("asks for no mix of letters, digits or symbols", () => {
    expect(passwordProblem("quietlanternriver", email)).toBeNull()
  })

  it("says each problem in the words the field shows", () => {
    expect(PASSWORD_PROBLEMS.too_short).toBe("Use at least 8 characters.")
    expect(PASSWORD_PROBLEMS.common).toBe(
      "That password is too common. Choose one that's harder to guess."
    )
  })
})
