import localFont from "next/font/local"

// The stall's two typefaces, served by the storefront itself. theme.css reads their variables
// into --font-sans and --font-hand, and fonts.test.ts holds the files to the old font budget.

/**
 * Bricolage Grotesque sets every word and is in the first screen of every page, so it is preloaded.
 * Words wait for it, blank, and only past about 3 s show in the fallback until it comes (ADR 0160).
 * The fallback is sized to match it, so the lines hold their places when it does.
 */
export const ui = localFont({
  src: "./fonts/bricolage-grotesque-400-700-latin-inr.woff2",
  weight: "400 700",
  style: "normal",
  variable: "--font-ui",
  display: "block",
  adjustFontFallback: "Arial",
})

/** Kalam writes the chalk aside alone, never the first thing read, so it isn't preloaded. Its aside waits. */
export const chalk = localFont({
  src: "./fonts/kalam-700-latin-inr.woff2",
  weight: "700",
  style: "normal",
  variable: "--font-chalk",
  display: "block",
  preload: false,
  adjustFontFallback: false,
})
