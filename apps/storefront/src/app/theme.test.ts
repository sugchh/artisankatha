import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

import { compile } from "@tailwindcss/node"
import { describe, expect, it } from "vitest"

// The compile check of 05 §6.3 ("Rules enforced in CI"): theme.css, built as
// @tailwindcss/postcss builds it, gives the measure its 40rem, the default
// border its 1.5px (Tailwind 4 has no border-1.5, so --default-border-width
// carries it), writes --color-primary on :root even though no utility names
// it, because Razorpay's handoff reads it from the page (ADR-135), and writes
// the root's scroll padding and the bars' rooms without rem (ADR-217). A
// change to the stylesheet or an upgrade of the compiler that breaks one of
// these fails here, not on a shopper's checkout.
//
// The old repo's test, brought in lesson 38. Its 05 sections and ADR numbers
// are the old repo's. Its first case compared theme.css with 05 §6.1, which
// this repo doesn't have: here theme.css is held to DESIGN.md (ADR 0035).
const APP = new URL("./", import.meta.url)

// DESIGN.md is the Haat design, and its front matter gives every token a
// value. The root's turbo.json names it among the storefront's test inputs,
// so an edit to DESIGN.md alone still runs the comparison again.
const DESIGN = new URL("../../../../DESIGN.md", import.meta.url)

async function built(candidates: string[]): Promise<string> {
  const theme = readFileSync(new URL("theme.css", APP), "utf8")
  const compiler = await compile(theme, { base: fileURLToPath(APP), onDependency: () => {} })
  return compiler.build(candidates)
}

describe("theme.css and DESIGN.md", () => {
  it("give each colour, corner and type role the same value", () => {
    const front = readFileSync(DESIGN, "utf8").split(/^---$/m)[1] ?? ""
    const theme = readFileSync(new URL("theme.css", APP), "utf8")
    const token = (name: string) => theme.match(new RegExp(`(?<![\\w-])${name}:\\s*([^;]+);`))?.[1]
    const colours = frontMap(front, "colors")
    expect(Object.keys(colours)).toHaveLength(13)
    // Prettier writes a hex colour in small letters, and DESIGN.md in capitals.
    for (const [name, hex] of Object.entries(colours))
      expect(token(`--color-${name}`)?.toUpperCase(), name).toBe(hex)
    const corners = frontMap(front, "rounded")
    expect(Object.keys(corners)).toHaveLength(6)
    for (const [name, px] of Object.entries(corners))
      expect(token(`--radius-${name}`), name).toBe(px)
    const typography = front.slice(front.indexOf("\ntypography:"))
    for (const role of Object.keys(SCALE)) {
      const type = frontMap(typography, role, "  ")
      expect(token(`--text-${role}`), role).toBe(type.fontSize)
      expect(token(`--text-${role}--line-height`), role).toBe(type.lineHeight)
    }
  })
})

/** One map of DESIGN.md's front matter, such as `colors:`: its `name: value` lines, two spaces further in. */
function frontMap(text: string, name: string, indent = ""): Record<string, string> {
  const block =
    text.match(new RegExp(`^${indent}${name}:\\n((?:${indent}  .*\\n)+)`, "m"))?.[1] ?? ""
  const line = new RegExp(`^${indent}  ([\\w-]+): "?([^"\\n]*)"?$`, "gm")
  return Object.fromEntries([...block.matchAll(line)].map(([, key, value]) => [key, value]))
}

describe("theme.css, compiled", () => {
  // An icon beside text sits in a box one line of that text high, so it
  // centres on the first line whatever the text's size (05 §7.2).
  it.skip("slice 49: boxes an icon beside text in one line of that text", async () => {
    const css = await built(["first-line-icon"])
    expect(css).toMatch(/\.first-line-icon\s*\{[^}]*height:\s*1lh;[^}]*\}/)
    expect(css).toMatch(/\.first-line-icon\s*\{[^}]*align-items:\s*center;[^}]*\}/)
    expect(css).toMatch(/\.first-line-icon\s*\{[^}]*flex-shrink:\s*0;[^}]*\}/)
  })

  it("gives the measure 40rem and the default border 1.5px", async () => {
    const css = await built(["max-w-measure", "border"])
    expect(css).toMatch(/--container-measure:\s*40rem;/)
    expect(css).toMatch(/\.max-w-measure\s*\{\s*max-width:\s*var\(--container-measure\);\s*\}/)
    expect(css).toMatch(/\.border\s*\{[^}]*border-width:\s*1\.5px;[^}]*\}/)
  })

  // WebKit resolves rem in the root's own properties at 16 px whatever the
  // root's font size, so a scroll padding written through --spacing kept its
  // default-size pixels with enlarged text in Safari. The bar heights are
  // lengths the root computes from em, and its descendants inherit them; for
  // a browser without @property the compiler writes their 0px on :root, where
  // they still inherit (ADR-217). The toast's room has no rule: the bag's
  // island writes it in pixels, and only its registration is read (ADR-219).
  // The header's pinned row is a room at the top too, and its tests of the
  // screen's size are em, so enlarged text raises them (ADR-253).
  it("writes the root's scroll padding and the bar heights it reads without rem", async () => {
    const css = await built([])
    const bars = ["--hold-bar-height", "--header-row-height", "--buy-bar-height", "--toast-height"]
    for (const name of ["scroll-padding-block", ...bars]) {
      const values = [...css.matchAll(new RegExp(`[{;\\s]${name}:\\s*([^;]+);`, "g"))]
      expect(values, name).not.toHaveLength(0)
      for (const [, value] of values) expect(value, name).not.toMatch(/rem|--spacing/)
    }
    for (const name of bars) {
      expect(css).toMatch(
        new RegExp(
          `@property ${name}\\s*\\{\\s*syntax: "<length>";\\s*inherits: true;\\s*initial-value: 0px;?\\s*\\}`
        )
      )
      expect(css).toMatch(new RegExp(`:root, :host\\s*\\{[^}]*${name}:\\s*0px;`))
    }
  })

  // The store's own: the checkout's hold bar measures its height while it is pinned and writes it on
  // the root (hold-countdown.tsx), and the top scroll padding keeps it free, with 16 px more.
  it("keeps the pinned hold bar's measured height free at the top of the screen", async () => {
    const css = await built([])
    expect(css).toMatch(
      /@property --hold-bar-height\s*\{\s*syntax: "<length>";\s*inherits: true;\s*initial-value: 0px;?\s*\}/
    )
    expect(css).toMatch(
      /scroll-padding-block:\s*calc\(var\(--hold-bar-height\) \+ var\(--header-row-height\) \+ 1em\)/
    )
  })

  // The store's own (ADR 0158): the header's row leaves on the way down with no script, where the
  // browser answers which way the page scrolled, and with the attribute the island sets elsewhere.
  it("draws the header's row away by the page's own scroll state, or by the island's mark", async () => {
    const css = await built(["header-away:-translate-y-full"])
    expect(css).toMatch(/html\s*\{[^}]*container:\s*page \/ scroll-state;/)
    expect(css).toMatch(
      /@container page scroll-state\(scrolled: bottom\)\s*\{\s*@container header scroll-state\(stuck: top\)/
    )
    // A sheet locks the page, and Chrome from 160 then says it scrolls no way.
    expect(css).not.toMatch(/scrollable: top/)
    expect(css).toMatch(/\[data-away\] > /)
  })

  it("writes the primary colour on :root with no utility asking for it", async () => {
    const css = await built([])
    expect(css).toMatch(/:root, :host\s*\{[^}]*--color-primary:\s*var\(--color-haldi\);/)
    // The old case read #F2B035. Prettier writes the hex in small letters (ADR 0035).
    expect(css).toMatch(/:root, :host\s*\{[^}]*--color-haldi:\s*#F2B035;/i)
  })
})

// The type scale the owner set on 2026-10-20 (#446, ADR-242): each role's
// size in px on a phone (390), at 1024 and at 1440, its weight and its
// tracking. A role's size is written once in theme.css as a ramp through
// the three points, and holds the phone's size below 390 and the desktop's
// above 1440. Body, small and label keep their one size.
const SCALE = {
  display: { px: [36, 44, 56], weight: "700", tracking: "-0.03em" },
  h1: { px: [30, 34, 40], weight: "700", tracking: "-0.02em" },
  h2: { px: [24, 26, 30], weight: "700", tracking: "-0.015em" },
  h3: { px: [19, 20, 22], weight: "600", tracking: "-0.01em" },
  lead: { px: [17, 18, 18], weight: "500", tracking: null },
  price: { px: [20, 22, 24], weight: "700", tracking: null },
  chalk: { px: [20, 22, 22], weight: "700", tracking: null },
  body: { px: [16, 16, 16], weight: null, tracking: null },
  small: { px: [14, 14, 14], weight: null, tracking: null },
  label: { px: [12, 12, 12], weight: "700", tracking: "0.08em" },
} as const
const WIDTHS = [390, 1024, 1440] as const

describe("the type roles in theme.css", () => {
  const theme = readFileSync(new URL("theme.css", APP), "utf8")
  const token = (name: string) =>
    theme.match(new RegExp(`(?<![\\w-])${name}:\\s*([^;]+);`))?.[1]?.trim() ?? null

  it("are the ten roles of the scale, and only those", () => {
    const roles = [...theme.matchAll(/(?<![\w-])--text-([a-z0-9]+):/g)].map(([, role]) => role)
    expect(roles.sort()).toEqual(Object.keys(SCALE).sort())
  })

  for (const [role, { px, weight, tracking }] of Object.entries(SCALE)) {
    it(`set ${role} at ${px.join(", ")} px on a phone, at 1024 and at 1440 px`, () => {
      const size = token(`--text-${role}`) ?? ""
      WIDTHS.forEach((width, index) => {
        expect(cssLength(size, width), `${role} at ${width} px`).toBeCloseTo(px[index]!, 1)
      })
      expect(cssLength(size, 360), `${role} at 360 px`).toBeCloseTo(px[0], 1)
      expect(cssLength(size, 1920), `${role} at 1920 px`).toBeCloseTo(px[2], 1)
      expect(token(`--text-${role}--font-weight`)).toBe(weight)
      expect(token(`--text-${role}--letter-spacing`)).toBe(tracking)
    })
  }
})

const UNIT_PX: Record<string, (viewport: number) => number> = {
  rem: () => 16,
  vw: (viewport) => viewport / 100,
}

/** A CSS length in px at a viewport width: numbers in rem and vw, joined by + and -, inside clamp() and max(). */
function cssLength(value: string, viewport: number): number {
  const tokens = value.match(/[a-z]+\(|\)|,|[+-](?=\s)|\d*\.?\d+[a-z]*/g) ?? []
  let at = 0
  const sum = (): number => {
    let total = term()
    while (tokens[at] === "+" || tokens[at] === "-") {
      const sign = tokens[at++] === "+" ? 1 : -1
      total += sign * term()
    }
    return total
  }
  const term = (): number => {
    const token = tokens[at++] ?? ""
    const call = token.match(/^(clamp|max)\($/)?.[1]
    if (call) {
      const args = [sum()]
      while (tokens[at] === ",") {
        at++
        args.push(sum())
      }
      if (tokens[at++] !== ")") throw new Error(`unclosed ${call}( in ${value}`)
      if (call === "max") return Math.max(...args)
      const [low = Number.NaN, preferred = Number.NaN, high = Number.NaN] = args
      return Math.max(low, Math.min(preferred, high))
    }
    const [, number, unit = ""] = token.match(/^(\d*\.?\d+)([a-z]*)$/) ?? []
    const toPx = UNIT_PX[unit]
    if (number === undefined || !toPx) throw new Error(`cannot read "${token}" in ${value}`)
    return Number(number) * toPx(viewport)
  }
  const length = sum()
  if (at !== tokens.length) throw new Error(`cannot read ${value}`)
  return length
}
