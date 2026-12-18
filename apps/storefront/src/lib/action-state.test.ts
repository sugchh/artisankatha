import { redirect } from "next/navigation"
import { UnrecognizedActionError } from "next/dist/client/components/unrecognized-action-error"
import { describe, expect, it, vi } from "vitest"

import {
  failedPress,
  failureKind,
  failureTitle,
  guardAction,
  guardCodeOf,
  isConnectionFailure,
  isGuardFailure,
  type GuardFailure,
} from "./action-state"

// The guard around a form's server action (04 E.1, T5.2; ADR-113, ADR-330):
// two errors thrown in the browser become the form's own failure state,
// built from what was submitted so the form keeps its input. A page left
// open across a deploy calls an action id the new build does not have, and
// Next throws its unrecognised-action error: the stale-action notice. A
// request that gets no answer (no connection, a dropped request) rejects
// with the browser's network error: the connection notice. An error the
// server threw, and a redirect, still go through to the page.

type State = { ok: boolean; code?: string; message: string; pincode?: string } | null

const failed = (payload: FormData, failure: GuardFailure): State => ({
  ok: false,
  ...failure,
  pincode: String(payload.get("pincode") ?? ""),
})

const submitted = () => {
  const data = new FormData()
  data.set("pincode", "700029")
  return data
}

describe("guardAction", () => {
  it("answers what the action answers when the request gets its answer", async () => {
    const action = vi.fn(async (): Promise<State> => ({ ok: true, message: "Added." }))
    const payload = submitted()

    expect(await guardAction(action, failed)(null, payload)).toEqual({
      ok: true,
      message: "Added.",
    })
    expect(action).toHaveBeenCalledWith(null, payload)
  })

  it("turns an action the server no longer has into the stale-action notice, keeping what was submitted", async () => {
    const action = async (): Promise<State> => {
      throw new UnrecognizedActionError('Server Action "abc" was not found on the server.')
    }

    expect(await guardAction(action, failed)(null, submitted())).toEqual({
      ok: false,
      code: "stale_action",
      message: "This page is out of date. Refresh it to carry on.",
      pincode: "700029",
    })
  })

  it("turns a request that gets no answer into the connection notice, keeping what was submitted", async () => {
    // Chrome's, Firefox's and Safari's words for the same network error.
    for (const words of [
      "Failed to fetch",
      "NetworkError when attempting to fetch resource.",
      "Load failed",
    ]) {
      const action = async (): Promise<State> => {
        throw new TypeError(words)
      }

      expect(await guardAction(action, failed)(null, submitted())).toEqual({
        ok: false,
        code: "connection_failed",
        message: "Check your connection, then try again.",
        pincode: "700029",
      })
    }
  })

  it("lets an error the server threw through to the page's boundary", async () => {
    // React rebuilds a server's error in the browser as a plain Error with its digest.
    const action = async (): Promise<State> => {
      throw Object.assign(new Error("An error occurred in the Server Components render."), {
        digest: "1234567890",
      })
    }

    await expect(guardAction(action, failed)(null, submitted())).rejects.toThrow(
      "An error occurred in the Server Components render."
    )
  })

  it("lets a redirect through, so the router follows it", async () => {
    const action = async (): Promise<State> => redirect("/bag")

    await expect(guardAction(action, failed)(null, submitted())).rejects.toMatchObject({
      digest: expect.stringMatching(/^NEXT_REDIRECT;/),
    })
  })
})

// The store's own: the checkout's confirm is a server function the form calls itself, and reads
// the same two errors by their code (ADR 0138).
describe("guardCodeOf", () => {
  it("names the guard's code for an error met before any answer, and none for any other", async () => {
    expect(guardCodeOf(new UnrecognizedActionError("a stale id"))).toBe("stale_action")
    expect(guardCodeOf(new TypeError("Failed to fetch"))).toBe("connection_failed")
    expect(guardCodeOf(new Error("An error occurred in the Server Components render."))).toBeNull()
    const redirected = await Promise.resolve()
      .then(() => redirect("/bag"))
      .catch((error: unknown) => error)
    expect(guardCodeOf(redirected)).toBeNull()
  })
})

describe("a failure's notice", () => {
  it("shows the stale-action notice as information with its sentence alone", () => {
    expect(failureKind("stale_action")).toBe("info")
    expect(failureTitle("stale_action")).toBeNull()
    expect(isConnectionFailure({ code: "stale_action" })).toBe(false)
    expect(isGuardFailure({ code: "stale_action" })).toBe(true)
  })

  it("shows the connection notice as an error with its title over its line, taking the focus", () => {
    expect(failureKind("connection_failed")).toBe("danger")
    expect(failureTitle("connection_failed")).toBe("We didn't hear back from the stall")
    expect(isConnectionFailure({ code: "connection_failed" })).toBe(true)
    expect(isGuardFailure({ code: "connection_failed" })).toBe(true)
  })

  it("shows an action's own refusal as an error with its sentence alone", () => {
    for (const code of ["insufficient_inventory", "bag_changed", "constructor"]) {
      expect(failureKind(code)).toBe("danger")
      expect(failureTitle(code)).toBeNull()
      expect(isConnectionFailure({ code })).toBe(false)
      expect(isGuardFailure({ code })).toBe(false)
    }
    expect(isConnectionFailure(null)).toBe(false)
    expect(isGuardFailure(null)).toBe(false)
  })

  it("builds a press's failure from the notice alone, for a press that posts hidden fields", () => {
    const failure: GuardFailure = {
      code: "connection_failed",
      message: "Check your connection, then try again.",
    }
    expect(failedPress(submitted(), failure)).toEqual({ ok: false, ...failure })
  })
})
