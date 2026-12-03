import { readFileSync } from "node:fs"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { useMediaQuery, WIDE_SCREEN } from "./media-query"

// The width query that picks Sort's menu or its sheet (ADR 0059). In the browser the answer comes
// from window.matchMedia, and the listing's browser journeys check both sides of 1,440 px. Here,
// what the server writes, and the width itself.

/** Prints what the hook answers. */
function Probe({ query }: { query: string }) {
  return <>{String(useMediaQuery(query))}</>
}

describe("useMediaQuery", () => {
  it("answers null in the server's HTML, where there is no window to ask", () => {
    expect(renderToStaticMarkup(<Probe query={WIDE_SCREEN} />)).toBe("null")
  })
})

describe("WIDE_SCREEN", () => {
  it("starts at theme.css's xl, 1,440 px at the browser's 16 px", () => {
    const theme = readFileSync(new URL("../app/theme.css", import.meta.url), "utf8")
    const xl = theme.match(/--breakpoint-xl: ([\d.]+rem);/)?.[1]

    expect(xl).toBe("90rem")
    expect(WIDE_SCREEN).toBe(`(width >= ${xl})`)
  })
})
