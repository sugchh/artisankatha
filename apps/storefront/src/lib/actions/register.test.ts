import { customerMessage } from "@artisankatha/shared"
import { FetchError } from "@medusajs/js-sdk"
import { redirect } from "next/navigation"
import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  clearRegistration,
  readRegistration,
  writeRegistration,
  writeSessionToken,
  type Registration,
} from "@/lib/medusa/cookies"
import { finishRegistration, startRegistration } from "@/lib/register"
// @ts-expect-error slice 51: Register has no emailed code yet
import { confirmEmailCode } from "@/lib/register"
// @ts-expect-error slice 51: Register has no emailed code yet
import { sendEmailCode } from "@/lib/register"
import { reportFailure } from "@/lib/report"

import { register } from "./register"
// @ts-expect-error slice 51: Register has no emailed code yet
import { confirmCode } from "./register"
// @ts-expect-error slice 51: Register has no emailed code yet
import { resendCode } from "./register"

// Register's Server Function with the Medusa calls and the cookies stubbed (ADR 0088). The old
// actions/register.test.ts comes whole. Its two cases of a form refused before any call run. Its
// cases of the emailed code wait for the code (slice 51 in round 3), the answer by how an account
// signs in for Google (slice 54), and the refused security check for Turnstile (slice 55). Its
// import and stub of lib/sign-in, which moves the bag after the code, are left out, since that
// module comes with the code; the waiting cases name moveBagToCustomer under the slice. The store's
// own cases make the account at once, answer a taken email and report a failure.

// The action reads Medusa's refusals through the request wrapper, which is server-only.
vi.mock("server-only", () => ({}))
vi.mock("next/navigation", () => ({
  redirect: vi.fn((path: string) => {
    throw new Error(`REDIRECT ${path}`)
  }),
}))
vi.mock("@/lib/medusa/cookies", () => ({
  readRegistration: vi.fn(),
  writeRegistration: vi.fn(),
  clearRegistration: vi.fn(),
  writeSessionToken: vi.fn(),
}))
vi.mock("@/lib/register", () => ({
  startRegistration: vi.fn(),
  sendEmailCode: vi.fn(),
  confirmEmailCode: vi.fn(),
  finishRegistration: vi.fn(),
}))
vi.mock("@/lib/report", () => ({ reportFailure: vi.fn() }))

const NOW = new Date("2026-10-17T10:00:00Z")

const form = (fields: Record<string, string>) => {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) data.set(name, value)
  return data
}

const filled = (over: Record<string, string> = {}) =>
  form({
    first_name: " Asha ",
    last_name: "Sen",
    email: "  Asha.Sen@Example.COM ",
    password: " quiet lantern river ",
    turnstile_token: "turnstile-token",
    next: "/checkout",
    ...over,
  })

/** The path an action redirected to. */
async function redirectOf(action: Promise<unknown>): Promise<string> {
  await expect(action).rejects.toThrow(/^REDIRECT /)
  return String(vi.mocked(redirect).mock.calls.at(-1)?.[0])
}

const refusal = (status: number, message: string) => new FetchError(message, "", status)

const KEPT: Registration = {
  first_name: "Asha",
  last_name: "Sen",
  email: "asha.sen@example.com",
  next: "/checkout",
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers({ toFake: ["Date"], now: NOW })
  vi.mocked(startRegistration).mockResolvedValue("registration-token")
  vi.mocked(finishRegistration).mockResolvedValue("customer-token")
  vi.mocked(readRegistration).mockResolvedValue({
    ...KEPT,
    // @ts-expect-error slice 51: a registration keeps no token yet
    token: "registration-token",
    sent_at: NOW.getTime() / 1000 - 120,
  })
})

describe("register", () => {
  it.skip("slice 51: registers the lowercased email with the password as typed, emails the code and goes to the code step", async () => {
    const path = await redirectOf(register(filled()))

    expect(startRegistration).toHaveBeenCalledWith({
      email: "asha.sen@example.com",
      password: " quiet lantern river ",
      turnstileToken: "turnstile-token",
    })
    expect(sendEmailCode).toHaveBeenCalledWith("registration-token", "asha.sen@example.com")
    expect(writeRegistration).toHaveBeenLastCalledWith({
      ...KEPT,
      token: "registration-token",
      sent_at: NOW.getTime() / 1000,
    })
    expect(path).toBe("/register/confirm")
  })

  it("keeps what was typed, never the password, and refuses a password the shared rule refuses before any call", async () => {
    const path = await redirectOf(register(filled({ password: "password1" })))

    expect(startRegistration).not.toHaveBeenCalled()
    expect(writeRegistration).toHaveBeenCalledWith(KEPT)
    expect(JSON.stringify(vi.mocked(writeRegistration).mock.calls)).not.toContain("password1")
    expect(path).toBe("/register?error=password_common&next=%2Fcheckout")
  })

  it("refuses a form without both names or a real email before any call", async () => {
    expect(await redirectOf(register(filled({ last_name: " " })))).toBe(
      "/register?error=names_missing&next=%2Fcheckout"
    )
    expect(await redirectOf(register(filled({ email: "asha" })))).toBe(
      "/register?error=email_invalid&next=%2Fcheckout"
    )
    expect(startRegistration).not.toHaveBeenCalled()
  })

  it.skip("slice 54: answers an email that has an account plainly, by how that account signs in", async () => {
    vi.mocked(startRegistration).mockRejectedValueOnce(
      // @ts-expect-error slice 54: customerMessage takes no details until Google signs in
      refusal(409, customerMessage("account_exists", { sign_in: "password" }))
    )
    expect(await redirectOf(register(filled()))).toBe(
      "/register?error=account_exists&next=%2Fcheckout"
    )

    vi.mocked(startRegistration).mockRejectedValueOnce(
      // @ts-expect-error slice 54: customerMessage takes no details until Google signs in
      refusal(409, customerMessage("account_exists", { sign_in: "google" }))
    )
    expect(await redirectOf(register(filled({ next: "" })))).toBe(
      "/register?error=signs_in_with_google"
    )
    expect(sendEmailCode).not.toHaveBeenCalled()
  })

  it.skip("slice 55: sends a refused security check back to the form, and reports a failure it did not expect", async () => {
    vi.mocked(startRegistration).mockRejectedValueOnce(
      // @ts-expect-error slice 55: the shared package has no turnstile_failed code yet
      refusal(403, customerMessage("turnstile_failed"))
    )
    expect(await redirectOf(register(filled()))).toBe(
      "/register?error=turnstile_failed&next=%2Fcheckout"
    )
    expect(reportFailure).not.toHaveBeenCalled()

    const failure = new Error("backend down")
    vi.mocked(startRegistration).mockRejectedValueOnce(failure)
    expect(await redirectOf(register(filled()))).toBe("/register?error=failed&next=%2Fcheckout")
    expect(reportFailure).toHaveBeenCalledWith("register_failed", failure)
  })

  it.skip("slice 51: goes on to the code step when the code email fails, where a new one can be sent", async () => {
    vi.mocked(sendEmailCode).mockRejectedValueOnce(
      // @ts-expect-error slice 50: the shared package has no security_email_unavailable code yet
      refusal(503, customerMessage("security_email_unavailable"))
    )

    const path = await redirectOf(register(filled()))

    expect(writeRegistration).toHaveBeenLastCalledWith({ ...KEPT, token: "registration-token" })
    expect(path).toBe("/register/confirm?error=email_unavailable")
  })
})

describe("register at once", () => {
  it("makes the account, signs the shopper in and returns to the page asked for, dropping what it kept", async () => {
    const path = await redirectOf(register(filled()))

    expect(startRegistration).toHaveBeenCalledWith({
      email: "asha.sen@example.com",
      password: " quiet lantern river ",
    })
    expect(finishRegistration).toHaveBeenCalledWith("registration-token", {
      email: "asha.sen@example.com",
      first_name: "Asha",
      last_name: "Sen",
    })
    expect(writeSessionToken).toHaveBeenCalledWith("customer-token")
    expect(clearRegistration).toHaveBeenCalled()
    expect(path).toBe("/checkout")
  })

  // The backend answers account_exists; Medusa's own 401 still answers a registration left
  // half-made, when another password comes (ADR 0089).
  it.each([
    [409, customerMessage("account_exists")],
    [401, "Identity with email already exists"],
  ])("answers %i under the email, keeping what was typed", async (status, message) => {
    vi.mocked(startRegistration).mockRejectedValueOnce(refusal(status, message))

    expect(await redirectOf(register(filled()))).toBe(
      "/register?error=account_exists&next=%2Fcheckout"
    )
    expect(writeRegistration).toHaveBeenCalledWith(KEPT)
    expect(finishRegistration).not.toHaveBeenCalled()
    expect(reportFailure).not.toHaveBeenCalled()
  })

  it("says to wait above the form when Register's limit refuses, keeping what was typed, and reports nothing", async () => {
    vi.mocked(startRegistration).mockRejectedValueOnce(
      refusal(429, customerMessage("rate_limited"))
    )

    expect(await redirectOf(register(filled()))).toBe("/register?error=wait&next=%2Fcheckout")
    expect(writeRegistration).toHaveBeenCalledWith(KEPT)
    expect(finishRegistration).not.toHaveBeenCalled()
    expect(reportFailure).not.toHaveBeenCalled()
  })

  it("reports any other 401 as a failure, not as an email that has an account", async () => {
    const failure = refusal(401, "Authentication failed")
    vi.mocked(startRegistration).mockRejectedValueOnce(failure)

    expect(await redirectOf(register(filled()))).toBe("/register?error=failed&next=%2Fcheckout")
    expect(reportFailure).toHaveBeenCalledWith("register_failed", failure)
  })

  it("reports a failure nobody refused, keeps the shopper signed out, and says so above the form", async () => {
    const failure = new Error("backend down")
    vi.mocked(finishRegistration).mockRejectedValueOnce(failure)

    expect(await redirectOf(register(filled({ next: "" })))).toBe("/register?error=failed")
    expect(reportFailure).toHaveBeenCalledWith("register_failed", failure)
    expect(writeSessionToken).not.toHaveBeenCalled()
    expect(clearRegistration).not.toHaveBeenCalled()
  })
})

describe("confirmCode", () => {
  it.skip("slice 51: confirms the code, makes the account, signs the shopper in, moves the bag and returns to where Register started", async () => {
    const path = await redirectOf(confirmCode(form({ code: " 482913 " })))

    expect(confirmEmailCode).toHaveBeenCalledWith("registration-token", "482913")
    expect(finishRegistration).toHaveBeenCalledWith("registration-token", {
      first_name: "Asha",
      last_name: "Sen",
    })
    expect(writeSessionToken).toHaveBeenCalledWith("customer-token")
    expect(clearRegistration).toHaveBeenCalled()
    // @ts-expect-error slice 51: the bag moves to the customer once the code is confirmed
    expect(moveBagToCustomer).toHaveBeenCalledWith("customer-token")
    expect(path).toBe("/checkout")
  })

  it.skip("slice 51: sends a wrong or expired code back to the code step, and makes no account", async () => {
    vi.mocked(confirmEmailCode).mockRejectedValueOnce(
      // @ts-expect-error slice 51: the shared package has no verification_required code yet
      refusal(403, customerMessage("verification_required"))
    )

    expect(await redirectOf(confirmCode(form({ code: "000000" })))).toBe(
      "/register/confirm?error=code"
    )
    expect(finishRegistration).not.toHaveBeenCalled()
    expect(writeSessionToken).not.toHaveBeenCalled()
  })

  it.skip("slice 51: starts again without a registration to confirm", async () => {
    vi.mocked(readRegistration).mockResolvedValueOnce({ ...KEPT })

    expect(await redirectOf(confirmCode(form({ code: "482913" })))).toBe("/register")
    expect(confirmEmailCode).not.toHaveBeenCalled()
  })

  it.skip("slice 51: keeps the shopper signed in when the bag cannot move, and reports it", async () => {
    const failure = new Error("cart gone")
    // @ts-expect-error slice 51: the bag moves to the customer once the code is confirmed
    vi.mocked(moveBagToCustomer).mockRejectedValueOnce(failure)

    expect(await redirectOf(confirmCode(form({ code: "482913" })))).toBe("/checkout")
    expect(reportFailure).toHaveBeenCalledWith("bag_transfer_failed", failure)
  })
})

describe("resendCode", () => {
  it.skip("slice 51: sends a new code and restarts the countdown", async () => {
    const path = await redirectOf(resendCode())

    expect(sendEmailCode).toHaveBeenCalledWith("registration-token", "asha.sen@example.com")
    expect(writeRegistration).toHaveBeenCalledWith({
      ...KEPT,
      token: "registration-token",
      sent_at: NOW.getTime() / 1000,
    })
    expect(path).toBe("/register/confirm?sent=1")
  })

  it.skip("slice 51: says to wait when the code was sent too recently, or that the email could not go", async () => {
    vi.mocked(sendEmailCode).mockRejectedValueOnce(refusal(429, customerMessage("rate_limited")))
    expect(await redirectOf(resendCode())).toBe("/register/confirm?error=wait")

    vi.mocked(sendEmailCode).mockRejectedValueOnce(
      // @ts-expect-error slice 50: the shared package has no security_email_unavailable code yet
      refusal(503, customerMessage("security_email_unavailable"))
    )
    expect(await redirectOf(resendCode())).toBe("/register/confirm?error=email_unavailable")
    expect(writeRegistration).not.toHaveBeenCalled()
  })
})
