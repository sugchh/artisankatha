import localFont from "next/font/local"

/** Bricolage Grotesque, the stall's one typeface, served by the storefront itself. */
export const ui = localFont({
  src: "./fonts/bricolage-grotesque-400-700-latin-inr.woff2",
  weight: "400 700",
  style: "normal",
  variable: "--font-ui",
  display: "optional",
  adjustFontFallback: "Arial",
})
