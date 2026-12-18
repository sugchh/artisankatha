import type { CSSProperties } from "react"

import { EMAIL_COLOURS, EMAIL_FONTS } from "./theme"

// The styles an email's body is made of. The space between paragraphs runs on bottom margins.

/**
 * The face and the colour every text style names: classic Outlook takes neither from the cell
 * around it, so a style without them falls back to Outlook's own face and black.
 */
export const text: CSSProperties = { fontFamily: EMAIL_FONTS.sans, color: EMAIL_COLOURS.kajal }

/** A paragraph of the body, the lead under the heading included. */
export const paragraph: CSSProperties = {
  ...text,
  margin: "0 0 12px",
  fontSize: "16px",
  lineHeight: "25px",
}

/** Small print in dust: a line's words, the tax line, the footer. */
export const small: CSSProperties = {
  ...text,
  margin: 0,
  color: EMAIL_COLOURS.dust,
  fontSize: "14px",
  lineHeight: "20px",
}

/** The khadi panel's cell, whose padding the frame's phone rule narrows. */
export const PANEL_CLASS = "panel"

/** A link in a body or the footer: neem, underlined, as the store's links are. */
export const linkStyle: CSSProperties = {
  color: EMAIL_COLOURS.neem,
  textDecoration: "underline",
}
