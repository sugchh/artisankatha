import { ABOUT_RELEASE_WORDS, LiveAboutResponse } from "@artisankatha/shared"
import { FetchError } from "@medusajs/js-sdk"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { env } from "@/lib/env"
import { readStore, storePath } from "@/lib/medusa/request"
import { reportFailure } from "@/lib/report"

import { readAbout } from "./about"

// What About draws, and how long the storefront keeps it (ADR 0175), with the Store API read and
// Next.js's cache stubbed. "use cache" does nothing under Vitest, so these cases read the calls that
// name the tag and the lifetime: "hours" for an hour, "minutes" for a minute.

const { cacheLife, cacheTag } = vi.hoisted(() => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }))
vi.mock("next/cache", () => ({ cacheLife, cacheTag }))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/env", () => ({ env: vi.fn() }))
vi.mock("@/lib/report", () => ({ reportFailure: vi.fn() }))
vi.mock("@/lib/medusa/request", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/medusa/request")>()),
  readStore: vi.fn(),
}))

const store = vi.mocked(readStore)
const RELEASE = { words: ABOUT_RELEASE_WORDS, photographs: [] }
const SAVED = {
  words: { ...ABOUT_RELEASE_WORDS, greeting: "Vanakkam!" },
  photographs: [1, 2, 3, 4, 5, 6].map((n) => ({
    url: `http://localhost:9000/static/saree-${n}.webp`,
    alt: `Saree ${n}`,
  })),
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(env).mockReturnValue({ phase: "run" } as ReturnType<typeof env>)
})

describe("readAbout", () => {
  it("reads the live version, and keeps it for an hour or until a save drops About's tag", async () => {
    store.mockResolvedValue({ about: SAVED })

    expect(await readAbout()).toEqual(SAVED)

    expect(store.mock.calls).toEqual([[LiveAboutResponse, storePath`/store/pages/about`]])
    expect(cacheTag.mock.calls).toEqual([["about"]])
    expect(cacheLife.mock.calls).toEqual([["hours"]])
  })

  it("answers the release's words with no photographs before the first save, for a minute", async () => {
    store.mockResolvedValue({ about: null })

    expect(await readAbout()).toEqual(RELEASE)

    expect(cacheTag.mock.calls).toEqual([["about"]])
    expect(cacheLife.mock.calls).toEqual([["minutes"]])
    expect(reportFailure).not.toHaveBeenCalled()
  })

  it("answers them for a minute when Medusa doesn't answer, and reports the failure", async () => {
    const failure = new FetchError("Internal Server Error", "Internal Server Error", 500)
    store.mockRejectedValue(failure)

    expect(await readAbout()).toEqual(RELEASE)

    expect(cacheTag.mock.calls).toEqual([["about"]])
    expect(cacheLife.mock.calls).toEqual([["minutes"]])
    expect(vi.mocked(reportFailure).mock.calls).toEqual([["about_read_failed", failure]])
  })

  it("answers them for a minute in a build, which asks Medusa for nothing", async () => {
    vi.mocked(env).mockReturnValue({ phase: "build" } as ReturnType<typeof env>)

    expect(await readAbout()).toEqual(RELEASE)

    expect(store).not.toHaveBeenCalled()
    expect(cacheTag.mock.calls).toEqual([["about"]])
    expect(cacheLife.mock.calls).toEqual([["minutes"]])
    expect(reportFailure).not.toHaveBeenCalled()
  })
})
