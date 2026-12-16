import type { CSSProperties } from "react"

import { EMAIL_COLOURS } from "./theme"

// The styles an email's body is made of. The space between paragraphs runs on bottom margins.

/** A paragraph of the body, the lead under the heading included. */
export const paragraph: CSSProperties = { margin: "0 0 12px", fontSize: "16px", lineHeight: "25px" }

/** A link in a body or the footer: neem, underlined, as the store's links are. */
export const linkStyle: CSSProperties = {
  color: EMAIL_COLOURS.neem,
  textDecoration: "underline",
}
