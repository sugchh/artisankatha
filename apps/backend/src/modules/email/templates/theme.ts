// The values of the Haat tokens the emails use, copied from the storefront's theme.css, since a
// mail app reads no stylesheet of ours. A unit test holds each one equal to theme.css. Colours and
// radii are keyed by their token's name. A mail app can't load the store's own sans, so every word
// is set in the system stack that theme.css names behind it (ADR 0127).
export const EMAIL_COLOURS = {
  cotton: "#FFFBF4",
  khadi: "#F4E9D6",
  jute: "#E4D5BC",
  haldi: "#F2B035",
  kajal: "#221C16",
  dust: "#6B6157",
  neem: "#2F5D3A",
} as const

export const EMAIL_RADII = {
  thumb: "12px",
  md: "16px",
  pill: "999px",
} as const

export const EMAIL_FONTS = {
  sans: '"Segoe UI", system-ui, -apple-system, Roboto, Arial, sans-serif',
} as const
