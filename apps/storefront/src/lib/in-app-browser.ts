// The in-app browsers Google refuses to sign in inside (ADR 0134): Google answers
// `disallowed_useragent` in embedded web views, Instagram's and Facebook's among them, which much
// of the store's traffic arrives in. Sign in and Register read the user agent on the server, with
// no script, and put one line in Continue with Google's place, naming the app.

export type InAppBrowser = "Instagram" | "Facebook"

/** The app whose browser a user agent names, or null for a browser of its own. */
export function inAppBrowserOf(userAgent: string | null | undefined): InAppBrowser | null {
  if (!userAgent) return null
  if (/\bInstagram\b/.test(userAgent)) return "Instagram"
  if (/\bFB(?:AN|AV|_IAB|IOS)\b|\[FB/.test(userAgent)) return "Facebook"
  return null
}

/** The line in Continue with Google's place inside an app's browser. */
export function inAppBrowserLine(app: InAppBrowser): string {
  return `Google sign-in doesn't work inside ${app}. Use your email, or open this page in your browser.`
}
