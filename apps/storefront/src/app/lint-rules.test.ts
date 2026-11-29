/* eslint-disable no-restricted-syntax -- this file feeds the styling rule the classes it must reject */
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

import { __unstable__loadDesignSystem } from "@tailwindcss/node"
import { ESLint } from "eslint"
import { beforeAll, describe, expect, it } from "vitest"

// The storefront's ESLint no-restricted-syntax rule (eslint.config.mjs) has
// two jobs. One styling system (owner decision 9, 04 B.3 rule 16): the @theme
// block of theme.css clears Tailwind's defaults, so a class from the default
// set compiles to nothing and Tailwind gives no warning, and the rule turns
// each such class, and each Resist token Haat retired (ADR-134), into an
// error that names the 05 replacement (05 §6.3). This test holds it to the
// theme: one example of every pattern is rejected with its replacement
// named, each class the rule says compiles to nothing does
// compile to nothing under theme.css, each replacement compiles, and the
// classes next to a rejected one (its -none form, the 05 tokens, a viewport
// breakpoint) and copy that merely contains a colour, shape or motion word
// pass. The link rule (04 E.1, ADR-38): every link takes the default App
// Shell prefetch, so a prefetch prop other than prefetch={false} is rejected.
// The route rule (04 E.1): no page opts out of caching with export const
// dynamic. The social card rule (04 E.9, ADR-250): openGraph is written only
// in lib/seo/canonical.ts, since a page's own replaces the brand card.
//
// The old repo's test, brought in lesson 40. Its owner decisions, 04 and 05
// sections and ADR numbers are the old repo's; here eslint.config.mjs names
// DESIGN.md's sections instead (ADR 0037). The link and route rules wait for
// slice 29 and the social card rule for slice 44, with what they guard. Four
// classes the theme doesn't make yet wait for the slices that bring them.

const APP = new URL("./", import.meta.url)
const STOREFRONT = new URL("../../", import.meta.url)

type Case = {
  rejected: string
  // Text the message must contain: the 05 replacement, or the rule when none fits.
  names: string
  // The 05 class that compiles in its place, when `names` is not that class.
  replacement?: string
}

// Classes §6.1 clears: each compiles to nothing under theme.css, and its
// replacement compiles.
const cleared: Case[] = [
  { rejected: "bg-red-500", names: "bg-cotton" },
  { rejected: "text-white", names: "text-cotton" },
  { rejected: "bg-black/40", names: "bg-kajal/42" },
  { rejected: "border-t-white", names: "text-kajal" },
  { rejected: "drop-shadow-black/10", names: "bg-kajal/42" },
  { rejected: "ring-offset-white", names: "focus-inset" },
  { rejected: "font-black", names: "font-bold" },
  { rejected: "font-extrabold", names: "font-bold" },
  { rejected: "font-light", names: "font-normal" },
  { rejected: "text-xs", names: "text-label" },
  { rejected: "text-sm", names: "text-small" },
  { rejected: "text-lg", names: "text-lead" },
  { rejected: "text-xl", names: "text-h3" },
  { rejected: "rounded-xs", names: "rounded-sm" },
  { rejected: "rounded-xl", names: "rounded-lg" },
  { rejected: "rounded-tl-xl", names: "rounded-lg" },
  { rejected: "rounded-t", names: "rounded-t-lg" },
  { rejected: "rounded-e", names: "rounded-sm" },
  { rejected: "max-w-2xs", names: "max-w-dialog" },
  { rejected: "w-xs", names: "w-drawer" },
  { rejected: "min-w-sm", names: "min-w-measure" },
  { rejected: "inline-xs", names: "same utility", replacement: "inline-drawer" },
  { rejected: "max-inline-7xl", names: "same utility", replacement: "max-inline-page" },
  { rejected: "basis-md", names: "same utility", replacement: "basis-measure" },
  { rejected: "columns-3xs", names: "same utility", replacement: "columns-measure" },
  { rejected: "@md:flex", names: "md:", replacement: "md:flex" },
  { rejected: "@max-md:flex", names: "md:", replacement: "md:flex" },
  { rejected: "@md/main:flex", names: "md:", replacement: "md:flex" },
  { rejected: "2xl:flex", names: "xl (1440px)", replacement: "xl:flex" },
  { rejected: "shadow-md", names: "shadow-sticker" },
  { rejected: "shadow-inner", names: "shadow-sticker" },
  { rejected: "inset-shadow-sm", names: "shadow-sticker" },
  { rejected: "drop-shadow-lg", names: "shadow-sticker" },
  { rejected: "text-shadow-2xs", names: "shadow-sticker" },
  { rejected: "backdrop-blur", names: "bg-kajal/42" },
  { rejected: "backdrop-blur-sm", names: "bg-kajal/42" },
  { rejected: "blur-md", names: "bg-kajal/42" },
  { rejected: "ease-in-out", names: "ease-out" },
  { rejected: "tracking-tight", names: "tracking-digits" },
  { rejected: "leading-relaxed", names: "text-body" },
  { rejected: "font-mono", names: "font-sans" },
  { rejected: "aspect-video", names: "aspect-piece" },
  { rejected: "perspective-near", names: "transform and opacity", replacement: "translate-y-1" },
]

// Resist's tokens, retired with Haat (ADR-134), and Haat's serif and
// Bengali faces, retired when one sans took every word (ADR-242): each
// compiles to nothing under theme.css, and the message names the Haat token
// in its place.
const retired: Case[] = [
  { rejected: "font-serif", names: "font-sans" },
  { rejected: "font-bengali", names: "font-sans" },
  { rejected: "bg-canvas", names: "cotton", replacement: "bg-cotton" },
  { rejected: "bg-surface", names: "cotton", replacement: "bg-cotton" },
  { rejected: "bg-sunk", names: "khadi", replacement: "bg-khadi" },
  { rejected: "border-line", names: "jute", replacement: "border-jute" },
  { rejected: "border-field", names: "sutli", replacement: "border-sutli" },
  { rejected: "text-ink", names: "kajal", replacement: "text-kajal" },
  { rejected: "text-ink-muted", names: "dust", replacement: "text-dust" },
  { rejected: "hover:bg-primary-hover", names: "haldi-press", replacement: "hover:bg-haldi-press" },
  { rejected: "outline-focus", names: "kajal", replacement: "outline-kajal" },
  { rejected: "text-success", names: "neem", replacement: "text-neem" },
  { rejected: "bg-success-soft", names: "neem-soft", replacement: "bg-neem-soft" },
  { rejected: "bg-warning-soft", names: "haldi-soft", replacement: "bg-haldi-soft" },
  {
    rejected: "aria-invalid:border-danger",
    names: "rani",
    replacement: "aria-invalid:border-rani",
  },
  { rejected: "bg-danger-soft", names: "rani-soft", replacement: "bg-rani-soft" },
  { rejected: "text-title", names: "text-h1" },
  { rejected: "text-heading", names: "text-h2" },
  { rejected: "lg:text-subheading", names: "text-h3", replacement: "lg:text-h3" },
  { rejected: "text-prose", names: "text-body" },
  { rejected: "shadow-overlay", names: "bg-kajal/42" },
  { rejected: "shadow-sticky", names: "bg-kajal/42" },
  { rejected: "ease-soft", names: "ease-out" },
  { rejected: "aspect-product", names: "aspect-piece" },
  { rejected: "lg:aspect-plate", names: "aspect-piece", replacement: "lg:aspect-landscape" },
  { rejected: "max-w-buy", names: "max-w-measure" },
]

// Classes Tailwind compiles that 05 bans by decision: the message names the
// rule or the replacement, and never claims the class compiles to nothing.
const decided: Case[] = [
  { rejected: "text-[11px]", names: "12px floor" },
  { rejected: "rounded-[3px]", names: "rounded-sm" },
  { rejected: "rounded-full", names: "rounded-pill" },
  { rejected: "rounded-t-full", names: "rounded-pill" },
  { rejected: "dark:bg-cotton", names: "Light only" },
  { rejected: "outline-none", names: "focus-inset" },
  { rejected: "outline-hidden", names: "focus-inset" },
  { rejected: "focus-visible:border-ring", names: "focus-field" },
  { rejected: "focus-visible:ring-2", names: "focus-field" },
  { rejected: "ring-offset-2", names: "focus-inset" },
  { rejected: "aria-invalid:ring-2", names: "focus-inset" },
  { rejected: "bg-primary/50", names: "bg-haldi-press" },
  { rejected: "bg-haldi/80", names: "bg-haldi-press" },
  { rejected: "bg-destructive/50", names: "bg-haldi-press" },
  { rejected: "max-w-prose", names: "max-w-measure" },
  { rejected: "ease-linear", names: "ease-out" },
  { rejected: "animate-pulse", names: "transform and opacity" },
  { rejected: "animate-ping", names: "transform and opacity" },
  { rejected: "shadow-[0_2px_4px_var(--color-kajal)]", names: "shadow-sticker" },
  { rejected: "drop-shadow-[0_1px_0_var(--color-kajal)]", names: "shadow-sticker" },
  { rejected: "aria-disabled:text-jute", names: "text-dust" },
  { rejected: "disabled:bg-jute", names: "bg-khadi" },
  { rejected: "aria-disabled:border-jute", names: "border-sutli" },
  { rejected: "aria-disabled:hover:bg-jute", names: "bg-khadi" },
  { rejected: "data-[disabled]:border-jute", names: "border-sutli" },
  { rejected: "aria-[disabled=true]:text-jute", names: "text-dust" },
  { rejected: "disabled:ring-jute", names: "border-sutli" },
  { rejected: "aria-disabled:border-t-jute", names: "border-sutli" },
]

// Colour literals: every colour value lives once in theme.css.
const literals = [
  "#FFFBF4",
  "#fff",
  "bg-[#F2B035]",
  "rgb(0 0 0 / 0.24)",
  "oklch(0.5 0.1 250)",
  "color-mix(in oklab, red, blue)",
]

// The classes next to a rejected one: each compiles under theme.css and passes.
const neighbours = [
  "rounded-sm",
  "rounded-thumb",
  "rounded-md",
  "rounded-tile",
  "rounded-lg",
  "rounded-pill",
  "rounded-t-lg",
  "rounded-l-md",
  "rounded-none",
  "shadow-none",
  "shadow-sticker",
  "inset-shadow-none",
  "drop-shadow-none",
  "text-shadow-none",
  "blur-none",
  "backdrop-blur-none",
  "leading-none",
  "leading-5",
  "tabular-nums",
  "tracking-digits",
  "max-w-page",
  "max-w-menu",
  "w-drawer",
  "sm:flex",
  "max-sm:flex",
  "md:flex",
  "xl:flex",
  "min-[24rem]:gap-2",
  "@container",
  "@container/main",
  "@min-[400px]:flex",
  "ease-out",
  "ease-in",
  "duration-240",
  "font-sans",
  "font-hand",
  "font-semibold",
  "font-bold",
  "aspect-piece",
  "aspect-hero",
  "aspect-landscape",
  "text-label",
  "text-h1",
  "text-chalk",
  "bg-kajal/42",
  "bg-kajal/92",
  "border-jute",
  "border-sutli",
  "ring-rani",
  "hover:bg-haldi-press",
  "focus-field",
  "focus-inset",
  "first-line-icon",
  "animate-spin",
]

// Copy that contains a colour, shape or motion word, and passes.
const copy = [
  "off-white linen",
  "Order #1042",
  "a rounded brass bowl",
  "shadow puppets from Andhra",
  "tracking your parcel",
  "the leading maker of the district",
  "a blur of indigo",
  "dyed with haldi and neem",
  "write to hello@artisankatha.com",
]

let eslint: ESLint
let toCss: (candidate: string) => string | null

// The first lint loads the whole flat config (Next's plugin, the TypeScript
// parser), which took eleven seconds on a cold CI runner beside the other
// workspaces' tasks; it happens here, under the hook's own timeout, so no
// case pays for it.
beforeAll(async () => {
  eslint = new ESLint({ cwd: fileURLToPath(STOREFRONT) })
  await eslint.lintText("export {}\n", { filePath: "src/probe.tsx" })
  const theme = readFileSync(new URL("theme.css", APP), "utf8")
  // The design system compiled from theme.css, as @tailwindcss/postcss builds
  // it. The loader is the one Tailwind's own tooling uses; its name says the
  // export may move in an upgrade, which the exact pin turns into a red test.
  const design = await __unstable__loadDesignSystem(theme, { base: fileURLToPath(APP) })
  toCss = (candidate) => design.candidatesToCss([candidate])[0] ?? null
}, 60_000)

async function ruleErrors(code: string, file = "src/probe.tsx"): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: file })
  return (result?.messages ?? [])
    .filter((message) => message.ruleId === "no-restricted-syntax")
    .map((message) => message.message)
}

const literal = (value: string) => `export const probe = ${JSON.stringify(value)}\n`

describe("the styling rule", () => {
  it.each([...cleared, ...retired, ...decided])(
    "rejects $rejected, naming $names",
    async ({ rejected, names }) => {
      const errors = await ruleErrors(literal(rejected))
      expect(errors.length).toBeGreaterThanOrEqual(1)
      expect(errors.some((message) => message.includes(names))).toBe(true)
    }
  )

  it.each(literals)("rejects the colour literal %s", async (value) => {
    const errors = await ruleErrors(literal(value))
    expect(errors.some((message) => message.includes("theme.css"))).toBe(true)
  })

  it.each(neighbours)("passes %s", async (value) => {
    expect(await ruleErrors(literal(value))).toEqual([])
  })

  it.each(copy)("passes the copy %j", async (value) => {
    expect(await ruleErrors(literal(value))).toEqual([])
  })

  it("reads template literals too", async () => {
    const errors = await ruleErrors("export const probe = (x: string) => `${x} backdrop-blur-sm`\n")
    expect(errors.some((message) => message.includes("bg-kajal/42"))).toBe(true)
  })

  it("rejects a jute edge on a pill, and passes jute on a panel and sutli on a pill (ADR-186)", async () => {
    for (const value of ["rounded-pill border border-jute", "border-jute bg-cotton rounded-pill"]) {
      const errors = await ruleErrors(literal(value))
      expect(errors.some((message) => message.includes("border-sutli"))).toBe(true)
    }
    for (const value of [
      "rounded-pill border border-sutli",
      "rounded-md border border-jute",
      "rounded-pill bg-jute",
    ]) {
      expect(await ruleErrors(literal(value))).toEqual([])
    }
  })

  it("keeps the shadcn alias names inside components/ui", async () => {
    for (const value of [
      "bg-background text-muted-foreground",
      "bg-primary text-primary-foreground",
    ]) {
      expect(await ruleErrors(literal(value), "src/components/ui/probe.tsx")).toEqual([])
      const outside = await ruleErrors(literal(value))
      expect(outside.some((message) => message.includes("components/ui"))).toBe(true)
    }
  })
})

describe.skip("slice 29: the link rule", () => {
  const link = (props: string) =>
    `import Link from "next/link"\nexport const probe = <Link href="/" ${props}>Home</Link>\n`

  it.each(["prefetch", "prefetch={true}", 'prefetch="auto"', "prefetch={null}"])(
    "rejects a link with %s",
    async (props) => {
      const errors = await ruleErrors(link(props))
      expect(errors.some((message) => message.includes("App Shell prefetch"))).toBe(true)
    }
  )

  it("passes a link with prefetch={false} and a link with no prefetch prop", async () => {
    expect(await ruleErrors(link("prefetch={false}"))).toEqual([])
    expect(await ruleErrors(link(""))).toEqual([])
  })
})

describe("the raw HTML rule", () => {
  const code = 'export const probe = <script dangerouslySetInnerHTML={{ __html: "{}" }} />\n'

  it("rejects dangerouslySetInnerHTML everywhere but the JSON-LD builder", async () => {
    for (const file of ["src/probe.tsx", "src/components/ui/probe.tsx"]) {
      const errors = await ruleErrors(code, file)
      expect(errors.some((message) => message.includes("json-ld.tsx"))).toBe(true)
    }
    expect(await ruleErrors(code, "src/lib/seo/json-ld.tsx")).toEqual([])
  })

  it("keeps the other rules in the JSON-LD builder", async () => {
    const errors = await ruleErrors(literal("bg-red-500"), "src/lib/seo/json-ld.tsx")
    expect(errors.some((message) => message.includes("bg-cotton"))).toBe(true)
  })
})

describe.skip("slice 44: the social card rule", () => {
  const code = 'export const metadata = { title: "Help", openGraph: { title: "Help" } }\n'

  it("rejects openGraph outside the social card's builder", async () => {
    for (const file of ["src/app/help/page.tsx", "src/components/information/probe.tsx"]) {
      const errors = await ruleErrors(code, file)
      expect(errors.some((message) => message.includes("openGraphImage"))).toBe(true)
    }
  })

  it.each([
    'export const metadata = { "openGraph": { title: "Help" } }\n',
    'const metadata: { openGraph?: object } = {}\nmetadata.openGraph = { title: "Help" }\nexport { metadata }\n',
  ])("rejects openGraph however it is written: %s", async (written) => {
    const errors = await ruleErrors(written, "src/app/help/page.tsx")
    expect(errors.some((message) => message.includes("openGraphImage"))).toBe(true)
  })

  it("passes code that reads openGraph", async () => {
    const reading =
      "declare const parent: { openGraph?: object }\nexport const { openGraph } = parent\n"
    expect(await ruleErrors(reading, "src/probe.ts")).toEqual([])
  })

  it("passes openGraph in the builder and its test, and keeps the other rules there", async () => {
    expect(await ruleErrors(code, "src/lib/seo/canonical.ts")).toEqual([])
    expect(await ruleErrors(code, "src/lib/seo/canonical.test.ts")).toEqual([])
    const errors = await ruleErrors(literal("bg-red-500"), "src/lib/seo/canonical.ts")
    expect(errors.some((message) => message.includes("bg-cotton"))).toBe(true)
  })
})

describe.skip("slice 29: the route rule", () => {
  it("rejects export const dynamic", async () => {
    const errors = await ruleErrors('export const dynamic = "force-dynamic"\n')
    expect(errors.some((message) => message.includes("static shell"))).toBe(true)
  })

  it("passes the other route exports", async () => {
    expect(await ruleErrors('export const metadata = { title: "Bag" }\n')).toEqual([])
    expect(await ruleErrors("export default function Page() {\n  return null\n}\n")).toEqual([])
  })
})

// Classes theme.css doesn't make yet. The two skipped cases at the end of the
// next block name the slices that bring them.
const later = new Set([
  "focus-inset",
  "focus-visible:border-ring",
  "bg-destructive/50",
  "first-line-icon",
])
const now = (value: string) => !later.has(value)

describe("the styling rule against theme.css", () => {
  it.each([...cleared, ...retired].filter((row) => now(row.replacement ?? row.names)))(
    "$rejected compiles to nothing and $names compiles",
    ({ rejected, names, replacement }) => {
      expect(toCss(rejected)).toBeNull()
      expect(toCss(replacement ?? names)).not.toBeNull()
    }
  )

  it.each(decided.filter((row) => now(row.rejected)))(
    "$rejected compiles, so 05 bans it by decision",
    ({ rejected }) => {
      expect(toCss(rejected)).not.toBeNull()
    }
  )

  it.each(neighbours.filter(now))("%s compiles", (value) => {
    expect(toCss(value)).not.toBeNull()
  })

  it.skip("slice 23: focus-inset, and shadcn's ring and destructive names, compile", () => {
    expect(toCss("ring-offset-white")).toBeNull()
    for (const value of ["focus-inset", "focus-visible:border-ring", "bg-destructive/50"]) {
      expect(toCss(value)).not.toBeNull()
    }
  })

  it.skip("slice 49: first-line-icon compiles", () => {
    expect(toCss("first-line-icon")).not.toBeNull()
  })
})
