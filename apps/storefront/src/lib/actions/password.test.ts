import { customerMessage } from "@artisankatha/shared"
import { FetchError } from "@medusajs/js-sdk"
import { redirect } from "next/navigation"
import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  clearResetToken,
  clearTypedEmail,
  readResetToken,
  writeSessionToken,
  writeTypedEmail,
} from "@/lib/medusa/cookies"
import {
  requestPasswordReset,
  resetClaimsOf,
  saveNewPassword,
  signInWithPassword,
} from "@/lib/password"
// @ts-expect-error slice 56: there are no account details yet
import { readAccount } from "@/lib/data/account"
// @ts-expect-error slice 56: there are no account details yet
import { readForAccount } from "@/lib/data/account"
import { reportFailure } from "@/lib/report"
import { moveBagToCustomer } from "@/lib/sign-in"

import { requestReset, saveResetPassword, signIn } from "./password"
// @ts-expect-error slice 56: Details has no Change password yet
import { changePassword } from "./password"

// Sign in, Forgot and Reset's server actions (04 E.4.10, D.7, TMA.3;
// ADR-226, ADR-230) with the Medusa calls and the cookies stubbed: the email
// lowercased before any call and kept in its cookie, so a refused form and
// Forgot's answer come back with it; one neutral refusal for a wrong
// password or an unknown email; Forgot's one answer whatever the email;
// the shared rule checked before the link is spent; and a saved password
// signing the shopper in on this device, with the bag moved; and Details'
// Change password, the same request for the account's own email.
//
// The old file comes whole (ADR 0092). Sign in's cases run, the one for a sign-in that names no
// account with this store's meaning: a Register that stopped halfway. Since lesson 118 Forgot's
// and Reset's run (ADR 0131) but the two that send the security check's token (slice 55). Change
// password waits for the account's Details (slice 56). The store's own cases read Medusa's own
// words for a wrong password, keep no email longer than any account's, and give Forgot's reasons
// without the security check.

// The action reads Medusa's refusals through the request wrapper, which is server-only.
vi.mock("server-only", () => ({}))

vi.mock("next/navigation", () => ({
  redirect: vi.fn((path: string) => {
    throw new Error(`REDIRECT ${path}`)
  }),
}))
vi.mock("@/lib/medusa/cookies", () => ({
  writeSessionToken: vi.fn(),
  writeTypedEmail: vi.fn(),
  clearTypedEmail: vi.fn(),
  readResetToken: vi.fn(),
  clearResetToken: vi.fn(),
}))
vi.mock("@/lib/password", () => ({
  signInWithPassword: vi.fn(),
  requestPasswordReset: vi.fn(),
  saveNewPassword: vi.fn(),
  resetClaimsOf: vi.fn(),
}))
vi.mock("@/lib/sign-in", () => ({ moveBagToCustomer: vi.fn() }))
vi.mock("@/lib/data/account", () => ({ readAccount: vi.fn(), readForAccount: vi.fn() }))
vi.mock("@/lib/report", () => ({ reportFailure: vi.fn() }))

const form = (fields: Record<string, string>) => {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) data.set(name, value)
  return data
}

/** The path an action redirected to. */
async function redirectOf(action: Promise<unknown>): Promise<string> {
  await expect(action).rejects.toThrow(/^REDIRECT /)
  return String(vi.mocked(redirect).mock.calls.at(-1)?.[0])
}

const refusal = (status: number, message: string) => new FetchError(message, "", status)

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(signInWithPassword).mockResolvedValue("customer-token")
  vi.mocked(readResetToken).mockResolvedValue("reset-token")
  vi.mocked(resetClaimsOf).mockReturnValue({ email: "asha.sen@example.com" })
})

describe("signIn", () => {
  const filled = (over: Record<string, string> = {}) =>
    form({
      email: " Asha.Sen@Example.COM ",
      password: " quiet lantern ",
      next: "/checkout",
      ...over,
    })

  it("signs in with the lowercased email and the password as typed, keeps the session, moves the bag and returns", async () => {
    const path = await redirectOf(signIn(null, filled()))

    expect(signInWithPassword).toHaveBeenCalledWith("asha.sen@example.com", " quiet lantern ")
    expect(writeSessionToken).toHaveBeenCalledWith("customer-token")
    expect(moveBagToCustomer).toHaveBeenCalledWith("customer-token")
    expect(clearTypedEmail).toHaveBeenCalled()
    expect(path).toBe("/checkout")
  })

  it("answers a wrong password and an unknown email with one refusal, keeping the email and never the password", async () => {
    vi.mocked(signInWithPassword).mockRejectedValueOnce(
      refusal(401, customerMessage("invalid_credentials"))
    )

    const path = await redirectOf(signIn(null, filled()))

    expect(path).toBe("/login?error=invalid_credentials&next=%2Fcheckout")
    expect(writeTypedEmail).toHaveBeenCalledWith("asha.sen@example.com")
    expect(JSON.stringify(vi.mocked(writeTypedEmail).mock.calls)).not.toContain("lantern")
    expect(writeSessionToken).not.toHaveBeenCalled()
    expect(reportFailure).not.toHaveBeenCalled()
  })

  it("refuses an empty field before any call, in the same words", async () => {
    expect(await redirectOf(signIn(null, filled({ password: "" })))).toBe(
      "/login?error=invalid_credentials&next=%2Fcheckout"
    )
    expect(signInWithPassword).not.toHaveBeenCalled()
  })

  it("says to wait once the sign-in limit is spent, and reports a failure nobody refused on purpose", async () => {
    vi.mocked(signInWithPassword).mockRejectedValueOnce(
      refusal(429, customerMessage("rate_limited"))
    )
    expect(await redirectOf(signIn(null, filled({ next: "" })))).toBe("/login?error=rate_limited")

    const failure = new Error("backend down")
    vi.mocked(signInWithPassword).mockRejectedValueOnce(failure)
    expect(await redirectOf(signIn(null, filled({ next: "" })))).toBe("/login?error=failed")
    expect(reportFailure).toHaveBeenCalledWith("sign_in_failed", failure)
  })

  it("sends an identity whose code was never confirmed to Register, with its own line", async () => {
    vi.mocked(signInWithPassword).mockResolvedValueOnce(null)

    expect(await redirectOf(signIn(null, filled({ next: "" })))).toBe("/login?error=not_confirmed")
    expect(writeSessionToken).not.toHaveBeenCalled()
  })

  it("keeps the session when the bag cannot move, and reports it", async () => {
    const failure = new Error("cart gone")
    vi.mocked(moveBagToCustomer).mockRejectedValueOnce(failure)

    expect(await redirectOf(signIn(null, filled()))).toBe("/checkout")
    expect(writeSessionToken).toHaveBeenCalledWith("customer-token")
    expect(reportFailure).toHaveBeenCalledWith("bag_transfer_failed", failure)
  })
})

describe("requestReset", () => {
  const filled = (over: Record<string, string> = {}) =>
    form({ email: " Asha.Sen@Example.COM ", turnstile_token: "turnstile-token", ...over })

  it.skip("slice 55: asks for the link for the lowercased email with the security check, keeps the email and gives the one answer", async () => {
    const path = await redirectOf(requestReset(filled()))

    expect(requestPasswordReset).toHaveBeenCalledWith({
      email: "asha.sen@example.com",
      turnstileToken: "turnstile-token",
    })
    expect(writeTypedEmail).toHaveBeenCalledWith("asha.sen@example.com")
    expect(path).toBe("/forgot-password?sent=1")
  })

  it("refuses an email that is not one before any call", async () => {
    expect(await redirectOf(requestReset(filled({ email: "asha" })))).toBe(
      "/forgot-password?error=email_invalid"
    )
    expect(requestPasswordReset).not.toHaveBeenCalled()
  })

  it.skip("slice 55: says why a request was refused: the security check, the limit, or a failure it reports", async () => {
    vi.mocked(requestPasswordReset).mockRejectedValueOnce(
      // @ts-expect-error slice 55: there is no security check yet
      refusal(403, customerMessage("turnstile_failed"))
    )
    expect(await redirectOf(requestReset(filled()))).toBe("/forgot-password?error=turnstile_failed")

    vi.mocked(requestPasswordReset).mockRejectedValueOnce(
      refusal(429, customerMessage("rate_limited"))
    )
    expect(await redirectOf(requestReset(filled()))).toBe("/forgot-password?error=rate_limited")

    const failure = new Error("backend down")
    vi.mocked(requestPasswordReset).mockRejectedValueOnce(failure)
    expect(await redirectOf(requestReset(filled()))).toBe("/forgot-password?error=failed")
    expect(reportFailure).toHaveBeenCalledWith("password_link_failed", failure)
  })
})

describe("changePassword", () => {
  beforeEach(() => {
    // @ts-expect-error slice 56: there are no account details yet
    vi.mocked(readForAccount).mockImplementation(async (_here, read) =>
      read({ token: "jwt.customer", customerId: "cus_1" })
    )
    vi.mocked(readAccount).mockResolvedValue({
      email: "asha.sen@example.com",
      first_name: "Asha",
      last_name: "Sen",
      name: "Asha Sen",
      phone: null,
      addresses: [],
    })
  })

  it.skip("slice 56: asks for the link for the account's own email, never the form's, and says it went", async () => {
    const path = await redirectOf(
      changePassword(form({ email: "someone@example.com", turnstile_token: "turnstile-token" }))
    )

    expect(readForAccount).toHaveBeenCalledWith("/account/details", readAccount)
    expect(requestPasswordReset).toHaveBeenCalledWith({
      email: "asha.sen@example.com",
      turnstileToken: "turnstile-token",
    })
    expect(path).toBe("/account/details?password=sent")
  })

  it.skip("slice 56: comes back to Details with Forgot's reasons for a refused request", async () => {
    vi.mocked(requestPasswordReset).mockRejectedValueOnce(
      // @ts-expect-error slice 55: there is no security check yet
      refusal(403, customerMessage("turnstile_failed"))
    )
    expect(await redirectOf(changePassword(form({ turnstile_token: "" })))).toBe(
      "/account/details?password=turnstile_failed"
    )

    const failure = new Error("backend down")
    vi.mocked(requestPasswordReset).mockRejectedValueOnce(failure)
    expect(await redirectOf(changePassword(form({ turnstile_token: "t" })))).toBe(
      "/account/details?password=failed"
    )
    expect(reportFailure).toHaveBeenCalledWith("password_link_failed", failure)
  })
})

describe("saveResetPassword", () => {
  const filled = (password = "brass kettle monsoon") => form({ password })

  it("saves the new password under the link's token, signs the shopper in on this device and goes to the account", async () => {
    const path = await redirectOf(saveResetPassword(filled()))

    expect(saveNewPassword).toHaveBeenCalledWith("reset-token", "brass kettle monsoon")
    expect(clearResetToken).toHaveBeenCalled()
    expect(signInWithPassword).toHaveBeenCalledWith("asha.sen@example.com", "brass kettle monsoon")
    expect(writeSessionToken).toHaveBeenCalledWith("customer-token")
    expect(moveBagToCustomer).toHaveBeenCalledWith("customer-token")
    expect(path).toBe("/account")
  })

  it("checks the shared rule for the link's email before the link is spent", async () => {
    expect(await redirectOf(saveResetPassword(filled("password1")))).toBe(
      "/reset-password?error=password_common"
    )
    expect(await redirectOf(saveResetPassword(filled("asha.sen-2026")))).toBe(
      "/reset-password?error=password_contains_email"
    )
    expect(saveNewPassword).not.toHaveBeenCalled()
  })

  it("shows the expired link without a live token, and once Medusa refuses a spent one", async () => {
    vi.mocked(resetClaimsOf).mockReturnValueOnce(null)
    expect(await redirectOf(saveResetPassword(filled()))).toBe("/reset-password")
    expect(saveNewPassword).not.toHaveBeenCalled()

    vi.mocked(saveNewPassword).mockRejectedValueOnce(refusal(401, "Invalid token"))
    expect(await redirectOf(saveResetPassword(filled()))).toBe("/reset-password")
    expect(clearResetToken).toHaveBeenCalled()
    expect(reportFailure).not.toHaveBeenCalled()
  })

  it("reports a save nobody refused on purpose and keeps the link for another try", async () => {
    const failure = new Error("backend down")
    vi.mocked(saveNewPassword).mockRejectedValueOnce(failure)

    expect(await redirectOf(saveResetPassword(filled()))).toBe("/reset-password?error=failed")
    expect(reportFailure).toHaveBeenCalledWith("password_save_failed", failure)
    expect(clearResetToken).not.toHaveBeenCalled()
  })

  it("sends the shopper to Sign in when the password saved but the sign-in after it failed", async () => {
    const failure = new Error("backend down")
    vi.mocked(signInWithPassword).mockRejectedValueOnce(failure)

    expect(await redirectOf(saveResetPassword(filled()))).toBe("/login")
    expect(reportFailure).toHaveBeenCalledWith("sign_in_failed", failure)
  })
})

describe("requestReset, the store's own", () => {
  const filled = () => form({ email: " Asha.Sen@Example.COM " })

  it("asks for the link for the lowercased email, keeps the email and gives the one answer", async () => {
    const path = await redirectOf(requestReset(filled()))

    expect(requestPasswordReset).toHaveBeenCalledWith({ email: "asha.sen@example.com" })
    expect(writeTypedEmail).toHaveBeenCalledWith("asha.sen@example.com")
    expect(path).toBe("/forgot-password?sent=1")
  })

  it("says why a request was refused: the limit, or a failure it reports", async () => {
    vi.mocked(requestPasswordReset).mockRejectedValueOnce(
      refusal(429, customerMessage("rate_limited"))
    )
    expect(await redirectOf(requestReset(filled()))).toBe("/forgot-password?error=rate_limited")
    expect(reportFailure).not.toHaveBeenCalled()

    const failure = new Error("backend down")
    vi.mocked(requestPasswordReset).mockRejectedValueOnce(failure)
    expect(await redirectOf(requestReset(filled()))).toBe("/forgot-password?error=failed")
    expect(reportFailure).toHaveBeenCalledWith("password_link_failed", failure)
  })
})

describe("signIn, the store's own", () => {
  const asha = (email = "asha@example.com") => form({ email, password: "quiet lantern" })

  it("sends the Admin's email back with its own key, and reports a 401 in Medusa's words", async () => {
    vi.mocked(signInWithPassword).mockRejectedValueOnce(
      refusal(403, customerMessage("admin_email"))
    )
    expect(await redirectOf(signIn(null, asha("owner@example.com")))).toBe(
      "/login?error=admin_email"
    )
    expect(reportFailure).not.toHaveBeenCalled()

    // The store's route answers its own code, so Medusa's words mean something else answered.
    const medusa = refusal(401, "Invalid email or password")
    vi.mocked(signInWithPassword).mockRejectedValueOnce(medusa)
    expect(await redirectOf(signIn(null, asha()))).toBe("/login?error=failed")
    expect(reportFailure).toHaveBeenCalledWith("sign_in_failed", medusa)
  })

  it("keeps no email longer than any account's, and drops the one kept before", async () => {
    const path = await redirectOf(signIn(null, asha(`${"a".repeat(250)}@example.com`)))

    expect(path).toBe("/login?error=invalid_credentials")
    expect(writeTypedEmail).not.toHaveBeenCalled()
    expect(clearTypedEmail).toHaveBeenCalled()
    expect(signInWithPassword).not.toHaveBeenCalled()
  })
})
