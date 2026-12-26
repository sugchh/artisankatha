// The in-app browsers of Instagram and Facebook, which much of the store's traffic arrives in, read from
// the user agent on the server, with no script. Google answers `disallowed_useragent` in embedded web
// views (ADR 0134), so Sign in and Register put one line in Continue with Google's place, naming the app.
// Razorpay's window doesn't always appear there, so the checkout says so above the ways to pay (ADR 0212).

export type InAppBrowser = "Instagram" | "Facebook"

/**
 * The app whose browser a user agent names, or null for a browser of its own. Meta's other apps, such as
 * Messenger, send Facebook's marks as well, and count as Facebook here: Google refuses them all.
 */
export function inAppBrowserOf(userAgent: string | null | undefined): InAppBrowser | null {
  if (!userAgent) return null
  if (/\bInstagram\b/.test(userAgent)) return "Instagram"
  // MetaIAB stands alone in what Facebook sends on an iPhone since 2026, with none of the older marks.
  if (/\bFB(?:AN|AV|_IAB|IOS)\b|\[FB|\bMetaIAB\b/.test(userAgent)) return "Facebook"
  return null
}

/** What Facebook's own app sends: on an iPhone in both ways, on Android, and as Facebook Lite. */
const FACEBOOK_ITSELF = /\bFB(?:AN|_IAB)\/(?:FBIOS|FB4A|EMA)\b|\bMetaIAB Facebook\b/

/** Which of the two apps the shopper is paying inside, or null in any other browser, Messenger's included. */
export function payingInside(userAgent: string | null | undefined): InAppBrowser | null {
  const app = inAppBrowserOf(userAgent)
  return app === "Facebook" && !FACEBOOK_ITSELF.test(userAgent ?? "") ? null : app
}

/** The checkout's line above the ways to pay inside an app's browser. It names cash where the bag can have it. */
export function payingInsideLine(app: InAppBrowser, cashOffered: boolean): string {
  const otherWay = cashOffered ? ", or choose cash on delivery" : ""
  return `Paying online may not open inside ${app}. Open this page in your browser${otherWay}.`
}

/** The line in Continue with Google's place inside an app's browser. */
export function inAppBrowserLine(app: InAppBrowser): string {
  return `Google sign-in doesn't work inside ${app}. Use your email, or open this page in your browser.`
}
