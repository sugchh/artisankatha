import { defineConfig, globalIgnores } from "eslint/config"
import nextVitals from "eslint-config-next/core-web-vitals"
import nextTs from "eslint-config-next/typescript"

// One styling system (owner decision 9, 04 B.3 rules 9 and 16): Tailwind 4 on
// the 05 §6.1 @theme block in src/app/theme.css, Haat's tokens (ADR-134,
// ADR-135). That block clears Tailwind's default colours, text sizes,
// weights, tracking, leading, radii, shadows, blurs, perspectives, aspect
// ratios, easings, containers and breakpoints, so a class from the default
// set compiles to nothing and Tailwind gives no warning. The patterns below
// (05 §6.3, "Rules enforced in CI") turn each such class, a Resist token
// Haat retired, a colour literal in source, and the few classes Tailwind
// compiles whatever the theme (rounded-full, max-w-prose, an arbitrary
// shadow), and a control drawn in jute (ADR-186), into a lint error that
// names the token to use instead;
// src/app/lint-rules.test.ts holds them to theme.css. Class strings appear as
// string literals (className, cva variants, cn arguments) and inside
// template literals, so every pattern is checked on both node types.
// Patterns are anchored to a utility prefix, a size suffix or a whole value
// so that copy such as "off-white", "Order #1042" or "shadow puppets"
// passes; for that reason the bare words shadow, blur and rounded, which
// §6.1 also clears, stay out and only their sized and sided forms are
// rejected. A pattern may not contain "/": esquery's selector grammar ends
// the regex there, so "\x2F" stands for it.
const utility =
  "(?:bg|text|border(?:-[xysetrbl])?|ring|ring-offset|inset-ring|outline|fill|stroke|divide|placeholder|caret|accent|decoration|shadow|inset-shadow|drop-shadow|text-shadow|from|via|to)"

// Tailwind's container scale, which theme.css replaces with the 05
// containers, and its shadow scale, which it replaces with the one sticker.
const containerSize = "(?:3xs|2xs|xs|sm|md|lg|xl|[2-7]xl)"
const shadowSize = "(?:2xs|xs|sm|md|lg|xl|2xl)"

// Resist's tokens, retired with Haat (ADR-134, 05 §13.2): each compiles to
// nothing under theme.css.
const resistColour =
  "(?:canvas|surface|sunk|line|field|ink|ink-muted|primary-hover|focus|success|success-soft|warning-soft|danger|danger-soft)"

const bannedStyling = [
  [
    String.raw`\b(?:slate|gray|zinc|neutral|stone|mauve|olive|mist|taupe|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-(?:50|[1-9]00|950)\b`,
    "Raw Tailwind palette class: theme.css clears Tailwind's colours, so it compiles to nothing. Use a Haat token of 05 §2: bg-cotton, bg-khadi, border-jute, border-sutli, text-dust, text-kajal, bg-haldi, bg-haldi-soft, text-neem, bg-neem-soft, text-rani or bg-rani-soft.",
  ],
  [
    String.raw`\b(?:${utility}|font)-(?:white|black)\b`,
    "text-white, bg-black and font-black compile to nothing here (theme.css clears Tailwind's colours): Haat has no white or black. Words on neem, rani or kajal are text-cotton, words on haldi text-kajal, ink is text-kajal, the overlay scrim is bg-kajal/42, and the heaviest weight is font-bold (05 §2.1, §6.3 steps 7 and 8).",
  ],
  [
    String.raw`\b${utility}-${resistColour}\b(?![\w-])|\btext-(?:title|heading|subheading|prose)\b|\bshadow-(?:overlay|sticky)\b|\bease-soft\b|\baspect-(?:product|editorial|plate)\b|\b(?:max-w|min-w|w|basis)-buy\b`,
    "A Resist token Haat retired (ADR-134, 05 §13.2) compiles to nothing here. canvas and surface are cotton, sunk is khadi, line is jute, field is sutli, ink is kajal, ink-muted is dust, focus is kajal, success is neem, danger is rani, primary-hover is haldi-press, the washes are haldi-soft, neem-soft and rani-soft; text-title, text-heading and text-subheading are text-h1, text-h2 and text-h3, text-prose is text-body (text-lead for a page's one opening sentence); aspect-product is aspect-piece; ease-soft is ease-out; max-w-buy is max-w-measure; the bg-kajal/42 scrim, not a shadow, lifts an overlay.",
  ],
  [
    String.raw`^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$|\[#[0-9a-fA-F]{3,8}\]|\b(?:rgba?|hsla?|oklch|oklab|lab|lch|hwb|color-mix|light-dark)\(`,
    "Colour literal in source: every colour value lives once in theme.css (05 §6.1, 04 E.5). Use a token utility, or var(--color-*) where CSS is unavoidable.",
  ],
  [
    String.raw`\btext-(?:xs|sm|base|lg|xl|[2-9]xl)\b|\btext-\[`,
    "Tailwind's text sizes compile to nothing here (theme.css clears --text-*) and an arbitrary size breaks the 12px floor (05 §6.3 step 2). Use a 05 §3.5 role: text-display, text-h1, text-h2, text-h3, text-lead, text-body, text-small, text-label, text-price or text-chalk.",
  ],
  [
    String.raw`\brounded(?:-[a-z]{1,2})?-(?:xs|xl|[2-4]xl|full)\b|\brounded-(?:[trblse]|ss|se|ee|es|tl|tr|br|bl)\b(?!-)|\brounded(?:-[a-z]{1,2})?-\[`,
    "Only the six radii of 05 §5.1 exist: rounded-sm (8px), rounded-thumb (12px), rounded-md (16px), rounded-tile (20px), rounded-lg (24px) and rounded-pill, and a side takes one of them (rounded-t-lg). rounded-xs, rounded-xl and up and a side alone (rounded-t) compile to nothing; rounded-full and rounded-[...] are not a 05 radius (05 §6.3 step 1).",
  ],
  [String.raw`\bdark:`, "Light only (ADR-04, 05 §5.6): no dark: variant."],
  [
    String.raw`(?<![\w-])(?:max-|min-)?2xl:`,
    "2xl: compiles to nothing here: Haat's breakpoints are sm (640px), md (768px), lg (1024px) and xl (1440px) (05 §4.6).",
  ],
  [
    String.raw`\boutline-(?:none|hidden)\b|\bfocus(?:-visible)?:ring-|\bring-offset-|\bfocus-visible:border-ring\b|\baria-invalid:ring-`,
    "The global :focus-visible ring in theme.css, the kajal line with its haldi-soft halo, is the one focus style: outline-none removes it and ring classes add a second one. A field adds focus-field, padded rows inside a scroll container add focus-inset, and a card's stretched link uses .card-link (05 §6.3 step 3).",
  ],
  [
    String.raw`\bbg-(?:primary|destructive|haldi|neem|rani)\x2F\d+`,
    "A fill thinned with transparency is not a 05 state: hover and pressed use bg-haldi-press on haldi and bg-kajal on neem (05 §6.3 step 7); the only alpha colours are the scrims, bg-kajal/42 and bg-kajal/92.",
  ],
  [
    String.raw`\bmax-w-prose\b|\b(?:max-w|min-w|w|max-inline|min-inline|inline|basis|columns)-${containerSize}\b`,
    "Tailwind's container sizes (3xs to 7xl on max-w-, min-w-, w-, the inline- forms, basis- and columns-) compile to nothing here, and max-w-prose is a static 65ch. Use a 05 container on the same utility: max-w-page, max-w-measure, max-w-drawer, max-w-menu, max-w-dialog, w-drawer, min-w-measure (05 §4.2, §6.3 step 8).",
  ],
  [
    String.raw`(?<![\w-])@(?:max-|min-)?${containerSize}(?:\x2F[\w-]+)?:`,
    "Container-query breakpoints (@sm: to @7xl:, @max-md:, @md/name:) compile to nothing here: theme.css clears --container-* and keeps only the 05 containers. Use a viewport breakpoint (sm:, md:, lg:, xl:), or @min-[...]: on a @container.",
  ],
  [
    String.raw`\bshadow-inner\b|\bshadow-${shadowSize}\b|\b(?:inset|drop|text)-shadow(?:-${shadowSize})?\b(?!-)|\b(?:(?:inset|drop|text)-)?shadow-\[`,
    "Only shadow-sticker exists, under the one tilted sticker (05 §5.3): overlays are lifted by the bg-kajal/42 scrim, never by a shadow. Tailwind's shadow sizes, shadow-inner and the inset-shadow-, drop-shadow- and text-shadow- forms compile to nothing, and an arbitrary shadow is not a 05 shadow.",
  ],
  [
    String.raw`\b(?:backdrop-)?blur-(?:xs|sm|md|lg|xl|2xl|3xl)\b|\bbackdrop-blur\b(?!-)`,
    "backdrop-blur and the blur sizes compile to nothing here (theme.css clears --blur-*): there is no blur anywhere, and the overlay scrim is bg-kajal/42 (05 §5.3, §6.3 step 8).",
  ],
  [
    String.raw`\bease-(?:in-out|linear)\b`,
    "Haat has two easings (05 §5.4): ease-out for anything arriving, also the default, and ease-in for the same things leaving. ease-in-out compiles to nothing here, and ease-linear is not a 05 easing.",
  ],
  [
    String.raw`\bfont-(?:thin|extralight|light|extrabold)\b`,
    "Only font-normal (400), font-medium (500), font-semibold (600) and font-bold (700) exist (05 §3.5); the other weights compile to nothing.",
  ],
  [
    String.raw`\bfont-mono\b`,
    "Only font-sans and font-hand exist (05 §3.2); font-mono compiles to nothing, and figures line up with tabular-nums.",
  ],
  [
    String.raw`\bfont-(?:serif|bengali)\b`,
    "Haat has no serif and no Bengali face (ADR-242, 05 §3.2): font-serif and font-bengali compile to nothing. Every word is font-sans, the default, and a heading's weight and tracking come with its role (text-display, text-h1 to text-h3); a craft's native name inherits the sans, whose system faces draw its script, and the chalk aside is font-hand.",
  ],
  [
    String.raw`\btracking-(?:tighter|tight|normal|wide|wider|widest)\b`,
    "Letter-spacing comes with the 05 type roles (the headings' negative tracking, text-label's capitals) and tracking-digits for a PIN code or mobile number; tracking-tight and the other named values compile to nothing here (theme.css clears --tracking-*).",
  ],
  [
    String.raw`\bleading-(?:tight|snug|normal|relaxed|loose)\b`,
    "Line-height comes with the 05 type roles (text-body, text-small and the rest), or a spacing step such as leading-5 for a compact row; leading-tight and the other named values compile to nothing here (theme.css clears --leading-*).",
  ],
  [
    String.raw`\baspect-video\b`,
    "Only aspect-piece, aspect-square, aspect-hero and aspect-landscape exist (05 §6.1); aspect-video compiles to nothing.",
  ],
  [
    String.raw`\bperspective-(?:dramatic|near|normal|midrange|distant)\b`,
    "perspective-near and the other named perspectives compile to nothing here (theme.css clears --perspective-*): 05 motion is transform and opacity only (05 §5.4).",
  ],
  [
    String.raw`\banimate-(?:pulse|ping|bounce)\b`,
    "No pulse, ping or bounce: movement uses transform and opacity only, and skeletons are static (05 §5.4).",
  ],
  // ADR-186: no control is jute. Caught here: a disabled state in jute, in
  // any of its spellings and stacked with any other state, and a pill whose
  // one class string sets a jute edge. A pill whose classes are joined from
  // several strings (a cva base and variant, a cn call, a template) is out of
  // a lint rule's reach; src/components/ui/control-edges.test.tsx holds the
  // shared ones instead. Jute stays legal on its own for hairlines, rules,
  // fact tags, panels and cards, and for the lightbox's Close, the one light
  // edge on the dark backdrop.
  [
    String.raw`\b(?:aria-disabled|disabled|data-\[disabled\]|aria-\[disabled=true\])(?::[\w-]+)*:(?:bg|text|border(?:-[xysetrbl])?|ring|outline|fill|stroke)-jute\b|\brounded-pill\b.*\bborder-jute\b|\bborder-jute\b.*\brounded-pill\b`,
    "A control is never jute (ADR-186, 05 §2.3 rules 6 and 11): a pill or ring takes border-sutli, and a disabled control is text-dust on bg-khadi inside border-sutli. Jute is for hairlines, rules, fact tags, panels and cards; the lightbox's Close on its dark backdrop is the one jute edge on a control.",
  ],
]

// 05 §6.3: the names the shadcn primitives expect are read only inside
// components/ui; everywhere else the token names are used.
const shadcnAliasOutsideUi = [
  String.raw`\b${utility}-(?:background|foreground|card|card-foreground|popover|popover-foreground|primary|primary-foreground|secondary|secondary-foreground|muted|muted-foreground|accent|accent-foreground|destructive|border|input|ring)\b`,
  "A shadcn alias name (bg-primary, bg-background, text-muted-foreground, border-border, ...) belongs only in components/ui. Elsewhere use the token it points at: haldi, cotton, khadi, kajal, dust, neem, rani, jute, sutli (05 §6.3).",
]

const stylingSelectors = (patterns) =>
  patterns.flatMap(([pattern, message]) => [
    { selector: `Literal[value=/${pattern}/]`, message },
    { selector: `TemplateElement[value.raw=/${pattern}/]`, message },
  ])

// 04 E.1, ADR-38: with Partial Prefetching on, every link takes the default
// App Shell prefetch, and a per-link prefetch (a server render per link) is
// weighed link by link after launch. Only prefetch={false} may be written.
const linkPrefetch = {
  selector: 'JSXAttribute[name.name="prefetch"]:not([value.expression.value=false])',
  message:
    "A prefetch prop other than prefetch={false} is not set at launch: every link takes the default App Shell prefetch, and per-link prefetching is weighed link by link after launch (04 E.1, ADR-38).",
}

// 04 E.1, E.8: with Cache Components, no page or layout opts out of caching
// through a route segment config; every route has a static shell and its
// data sections stream inside Suspense.
const dynamicSegmentConfig = {
  selector: 'ExportNamedDeclaration > VariableDeclaration > VariableDeclarator[id.name="dynamic"]',
  message:
    "export const dynamic is not used: with Cache Components every route has a static shell, and data sections stream inside Suspense after connection() (04 E.1, ADR-38).",
}

// 04 E.1, ADR-38: with a static CSP and no nonces, the one raw HTML the
// storefront writes is the escaped JSON-LD, in its one builder. The
// analytics beacon's loader is a script element's text, which React
// escapes (lib/analytics.ts, ADR-179).
const JSON_LD_WRITER = "src/lib/seo/json-ld.tsx"
const rawHtml = {
  selector: 'JSXAttribute[name.name="dangerouslySetInnerHTML"]',
  message:
    "dangerouslySetInnerHTML is written only by the JSON-LD builder in src/lib/seo/json-ld.tsx, which escapes what it writes (04 E.1, ADR-38).",
}

// 04 E.9, ADR-250: a page with no photograph of its own takes the brand
// card, app/opengraph-image.jpg, which Next merges in only while the page
// sets no openGraph: a page's own openGraph replaces the inherited one whole,
// the card with it. So openGraph is written, as an object's key or by an
// assignment, only by the social card's builder, which writes it only with
// a photograph, and by the builder's test.
const SOCIAL_CARD_WRITERS = ["src/lib/seo/canonical.ts", "src/lib/seo/canonical.test.ts"]
const ownOpenGraph = {
  selector:
    'ObjectExpression > Property:matches([key.name="openGraph"], [key.value="openGraph"]), AssignmentExpression[left.property.name="openGraph"]',
  message:
    "A page's social card is set only through openGraphImage in src/lib/seo/canonical.ts: a page's own openGraph replaces the brand card whole, so one without an image leaves the page with no card (04 E.9, ADR-250).",
}

// Every restricted selector for storefront source. A rule that is not about
// styling is appended here so that every block below carries it.
const restrictedSyntax = [
  ...stylingSelectors(bannedStyling),
  linkPrefetch,
  dynamicSegmentConfig,
  ownOpenGraph,
]
const aliasBan = stylingSelectors([shadcnAliasOutsideUi])

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // Source only: this file's own pattern strings would match themselves.
    // Rule options do not merge, so each block below carries the whole list
    // its files take: the base list with the raw HTML ban everywhere, the
    // alias ban outside components/ui, no raw HTML ban in the JSON-LD
    // builder alone, and no openGraph ban in the social card's builder and
    // its test.
    files: ["src/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-syntax": ["error", ...restrictedSyntax, rawHtml],
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/components/ui/**", JSON_LD_WRITER],
    rules: {
      "no-restricted-syntax": ["error", ...restrictedSyntax, rawHtml, ...aliasBan],
    },
  },
  {
    files: [JSON_LD_WRITER],
    rules: {
      "no-restricted-syntax": ["error", ...restrictedSyntax, ...aliasBan],
    },
  },
  {
    files: SOCIAL_CARD_WRITERS,
    rules: {
      "no-restricted-syntax": [
        "error",
        ...restrictedSyntax.filter((rule) => rule !== ownOpenGraph),
        rawHtml,
        ...aliasBan,
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Written by `cn build` (npm run cn:tables), never by hand.
    "src/lib/cn-tables.ts",
  ]),
])

export default eslintConfig
