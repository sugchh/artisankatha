import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { writeGoogleSignIn } from "@/lib/medusa/cookies"
import { reportFailure } from "@/lib/report"
import { startGoogleSignIn } from "@/lib/sign-in"

import { GET } from "./route"

// The start of a Google sign-in (04 F.7): Medusa's Google address, its state
// kept in this browser's cookie beside the safe path back and the run's
// intent, a sign-in or Your details' Connect Google (ADR-325).
//
// The old file comes whole (ADR 0134). Its cookie holds no intent until Connect Google comes with
// Your details (slice 56, lesson 121), so the sign-in cases expect none, and the two cases of a
// connect run wait.

vi.mock("@/lib/medusa/cookies", () => ({ writeGoogleSignIn: vi.fn() }))
vi.mock("@/lib/report", () => ({ reportFailure: vi.fn() }))
vi.mock("@/lib/sign-in", () => ({ startGoogleSignIn: vi.fn() }))

const start = vi.mocked(startGoogleSignIn)
const GOOGLE = "https://accounts.google.com/o/oauth2/v2/auth?client_id=c&state=s1"

const get = (query = "") =>
  GET(new NextRequest(`http://storefront.localhost:8080/login/google${query}`))

beforeEach(() => {
  vi.clearAllMocks()
  start.mockResolvedValue(new URL(GOOGLE))
})

describe("GET /login/google", () => {
  it("keeps Google's state and the safe path back, and answers 303 to Google", async () => {
    const response = await get("?next=%2Fcheckout")

    expect(writeGoogleSignIn).toHaveBeenCalledWith({
      state: "s1",
      returnTo: "/checkout",
    })
    expect(response.status).toBe(303)
    expect(response.headers.get("location")).toBe(GOOGLE)
    expect(response.headers.get("cache-control")).toBe("no-store")
  })

  it("returns to the account for a path off the site", async () => {
    await get("?next=https%3A%2F%2Fevil.example")

    expect(writeGoogleSignIn).toHaveBeenCalledWith({
      state: "s1",
      returnTo: "/account",
    })
  })

  it.skip("slice 56: starts Connect Google as a connect run that returns to Your details, whatever path it names", async () => {
    const response = await get("?intent=connect&next=%2Fcheckout")

    expect(writeGoogleSignIn).toHaveBeenCalledWith({
      state: "s1",
      returnTo: "/account/details",
      intent: "connect",
    })
    expect(response.headers.get("location")).toBe(GOOGLE)
  })

  it("goes back to Sign in with its neutral line when the flow cannot start, and reports it", async () => {
    const failure = new Error("backend down")
    start.mockRejectedValue(failure)

    const response = await get()

    expect(writeGoogleSignIn).not.toHaveBeenCalled()
    expect(reportFailure).toHaveBeenCalledWith("google_sign_in_start_failed", failure)
    expect(response.headers.get("location")).toBe("/login?error=google")
  })

  it.skip("slice 56: goes back to Your details with its line when a connect run cannot start", async () => {
    start.mockRejectedValue(new Error("backend down"))

    const response = await get("?intent=connect")

    expect(response.headers.get("location")).toBe("/account/details?google=failed")
  })
})
