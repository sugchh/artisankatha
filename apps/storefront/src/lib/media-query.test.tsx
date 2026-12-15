import { readFileSync } from "node:fs"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { useMediaQuery, WIDE, WIDE_SCREEN } from "./media-query"

// The width queries that pick one overlay or another: Sort's menu or its sheet (ADR 0059), and the
// bag's and Shop by type's. In the browser the answer comes from window.matchMedia, and the browser
// journeys check both sides of each width. Here, what the server writes, and the widths themselves.

/** Prints what the hook answers. */
function Probe({ query }: { query: string }) {
  return <>{String(useMediaQuery(query))}</>
}

describe("useMediaQuery", () => {
  it("answers null in the server's HTML, where there is no window to ask", () => {
    expect(renderToStaticMarkup(<Probe query={WIDE_SCREEN} />)).toBe("null")
  })
})

describe("the widths", () => {
  it.each([
    { name: "WIDE", query: WIDE, breakpoint: "md", rem: "48rem" },
    { name: "WIDE_SCREEN", query: WIDE_SCREEN, breakpoint: "xl", rem: "90rem" },
  ])("$name starts at theme.css's $breakpoint, $rem", ({ query, breakpoint, rem }) => {
    const theme = readFileSync(new URL("../app/theme.css", import.meta.url), "utf8")

    expect(theme).toContain(`--breakpoint-${breakpoint}: ${rem};`)
    expect(query).toBe(`(width >= ${rem})`)
  })
})
