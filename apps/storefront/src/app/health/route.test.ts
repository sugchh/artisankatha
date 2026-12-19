import { afterEach, describe, expect, it, vi } from "vitest"

import { GET } from "./route"

// The old repo's test of this route, whole (ADR 0146).

describe("GET /health", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("answers 200 without calling the backend", async () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal("fetch", fetchSpy)

    const response = GET()

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ status: "ok" })
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})
