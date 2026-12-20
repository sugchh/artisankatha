import { describe, expect, it } from "vitest"

import { keepError, shownError } from "./hidden-errors"

// What Next.js 16.5 hands the caller of a "use cache" function that failed: an error of its own
// words, with the digest of the one that was thrown.
const hiddenBy = (error: unknown) =>
  Object.assign(new Error("An error occurred in the Server Components render."), {
    digest: (error as { digest: string }).digest,
  })

describe("an error that Next.js hides", () => {
  it("is found again by its digest, cause and all", () => {
    const thrown = keepError(new TypeError("fetch failed", { cause: new Error("ECONNREFUSED") }))

    expect(shownError(hiddenBy(thrown))).toBe(thrown)
    expect(shownError(thrown)).toBe(thrown)
  })

  it("keeps a digest of its own for each, and one that an error has already", () => {
    const [first, second] = [keepError(new Error("one")), keepError(new Error("two"))]
    expect(shownError(hiddenBy(first))).toBe(first)
    expect(shownError(hiddenBy(second))).toBe(second)

    const redirect = Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;/login" })
    expect(keepError(redirect)).toBe(redirect)
    expect(redirect.digest).toBe("NEXT_REDIRECT;/login")
  })

  it("is let go once a hundred newer ones have come", () => {
    const old = keepError(new Error("old"))
    const hidden = hiddenBy(old)
    for (let at = 0; at < 99; at += 1) keepError(new Error("newer"))
    expect(shownError(hidden)).toBe(old)

    keepError(new Error("the hundredth"))
    expect(shownError(hidden)).toBe(hidden)
  })

  it("leaves what is no error, or was never kept, as it is", () => {
    const stranger = Object.assign(new Error("another page's"), { digest: "377150411" })
    for (const value of [stranger, new Error("plain"), "words", null])
      expect(shownError(value)).toBe(value)
    expect(keepError("words")).toBe("words")
  })
})
