import localFont from "next/font/local"

// The stall's two typefaces, served by the storefront itself. theme.css reads their variables
// into --font-sans and --font-hand, and fonts.test.ts holds the files to the old font budget.

/**
 * Bricolage Grotesque sets every word and is in the first screen of every page, so it is preloaded,
 * with a fallback sized to match it. It is optional: a page that paints before it arrives keeps the
 * fallback, so no line moves under the shopper.
 */
export const ui = localFont({
  src: "./fonts/bricolage-grotesque-400-700-latin-inr.woff2",
  weight: "400 700",
  style: "normal",
  variable: "--font-ui",
  display: "optional",
  adjustFontFallback: "Arial",
})

/** Kalam writes the chalk aside alone, never the first thing read, so it isn't preloaded and swaps in. */
export const chalk = localFont({
  src: "./fonts/kalam-700-latin-inr.woff2",
  weight: "700",
  style: "normal",
  variable: "--font-chalk",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
})
