import { readFileSync } from "node:fs"

import { describe, expect, it } from "vitest"

const theme = readFileSync(new URL("./theme.css", import.meta.url), "utf8")

/** The hex value that theme.css gives a colour, such as "#fffbf4" for cotton. */
function colour(name: string): string {
  const match = theme.match(new RegExp(`--color-${name}: (#[0-9a-f]{6});`))
  if (!match?.[1]) throw new Error(`theme.css has no colour named ${name}`)
  return match[1]
}

/** How bright WCAG says a colour is, from 0 for black to 1 for white. */
function luminance(hex: string): number {
  const [red, green, blue] = [1, 3, 5]
    .map((at) => parseInt(hex.slice(at, at + 2), 16) / 255)
    .map((part) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4))
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}

/** WCAG's contrast ratio of two colours of the theme, from 1 to 21. */
function contrast(words: string, ground: string): number {
  const [light, dark] = [luminance(colour(words)), luminance(colour(ground))].sort((a, b) => b - a)
  return (light + 0.05) / (dark + 0.05)
}

describe("the Haat colours", () => {
  it.each([
    ["kajal", "cotton", 16.34],
    ["dust", "cotton", 5.86],
    ["dust", "khadi", 5.03],
    ["cotton", "neem", 7.41],
    ["kajal", "haldi", 8.86],
  ])("%s on %s has the contrast the Haat design gives, and passes 4.5", (words, ground, ratio) => {
    expect(contrast(words, ground)).toBeCloseTo(ratio, 2)
    expect(contrast(words, ground)).toBeGreaterThanOrEqual(4.5)
  })

  // WCAG 1.4.11 asks 3 of a control's edge against the ground it sits on.
  it.each([
    ["sutli", "cotton", 3.78],
    ["sutli", "khadi", 3.24],
  ])(
    "%s, the edge of a control, on %s has the contrast the Haat design gives, and passes 3",
    (edge, ground, ratio) => {
      expect(contrast(edge, ground)).toBeCloseTo(ratio, 2)
      expect(contrast(edge, ground)).toBeGreaterThanOrEqual(3)
    }
  )

  it("keeps haldi a fill: as words on cotton it fails 3", () => {
    expect(contrast("haldi", "cotton")).toBeLessThan(3)
  })
})
