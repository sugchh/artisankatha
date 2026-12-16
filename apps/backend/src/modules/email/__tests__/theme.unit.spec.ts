import { readFileSync } from "node:fs"
import path from "node:path"

import { EMAIL_COLOURS, EMAIL_FONTS, EMAIL_RADII } from "../templates/theme"

// The email theme mirrors the storefront's one home of token values (04 E.5,
// B.9 "No duplicated rules"): the colours and the radii by token name, and
// the system stack behind the storefront's self-hosted sans, which an email
// client cannot load. When 05 changes a value, theme.css changes first and
// this test names the email constant to follow it.

const THEME_CSS = readFileSync(
  path.join(__dirname, "../../../../../storefront/src/app/theme.css"),
  "utf8"
)

/** The value theme.css declares for one custom property, as written there. */
function declared(property: string): string {
  const match = THEME_CSS.match(new RegExp(`^\\s*${property}:\\s*([^;]+);`, "m"))
  if (!match) throw new Error(`theme.css declares no ${property}`)
  return match[1]!.trim()
}

describe("the email theme", () => {
  it("holds each colour at the value theme.css gives its token", () => {
    expect(Object.keys(EMAIL_COLOURS).length).toBeGreaterThan(0)
    for (const [token, value] of Object.entries(EMAIL_COLOURS)) {
      expect({ token, value: value.toUpperCase() }).toEqual({
        token,
        value: declared(`--color-${token}`).toUpperCase(),
      })
    }
  })

  it("holds each radius at the value theme.css gives its token", () => {
    expect(Object.keys(EMAIL_RADII).length).toBeGreaterThan(0)
    for (const [token, value] of Object.entries(EMAIL_RADII)) {
      expect({ token, value }).toEqual({ token, value: declared(`--radius-${token}`) })
    }
  })

  // One sans sets every word, headings included, in the store and in the
  // emails (ADR-242), so the two keep one stack between them: the system
  // faces mail apps have, since a hosted font would tell a third party who
  // opened the email (ADR-248).
  it("uses the storefront's one fallback stack, the system sans", () => {
    expect(EMAIL_FONTS).toEqual({
      sans: '"Segoe UI", system-ui, -apple-system, Roboto, Arial, sans-serif',
    })
    expect(`var(--font-ui), ${EMAIL_FONTS.sans}`).toBe(declared("--font-sans"))
  })
})
