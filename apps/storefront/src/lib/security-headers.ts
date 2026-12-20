import { mediaUrls } from "./media"

// The headers that tell a shopper's browser what the store's pages may do (ADR 0105), which
// next.config.ts sends. An answer that can be a document takes all five. The build's own files
// under /_next/static (scripts, the stylesheet, fonts) take the two that hold for any file, since
// a browser applies the other three to a document alone.
//
// The policy is one string for every page, so Next.js's own inline scripts need 'unsafe-inline'
// (Next.js's guide, "Without Nonces"): a nonce would render every page on each request, and lose
// the shells Cache Components draws ahead of time (ADR 0048).

export type SecurityHeaderOptions = Readonly<{
  /** NEXT_PUBLIC_SITE_URL: only a site served over https asks the browser to upgrade to https. */
  siteUrl: string
  /** NEXT_PUBLIC_MEDIA_URL as the build has it: the policy names each address's origin alone. */
  mediaUrl: string | undefined
  /** The development server (next dev), not a built one. */
  development: boolean
}>

export function contentSecurityPolicy({
  siteUrl,
  mediaUrl,
  development,
}: SecurityHeaderOptions): string {
  const media = mediaUrls(mediaUrl).map((url) => url.origin)
  const https = new URL(siteUrl).protocol === "https:"
  const directives: readonly (readonly string[])[] = [
    ["default-src", "'self'"],
    [
      "script-src",
      "'self'",
      "'unsafe-inline'",
      // React reads with eval on the development server alone, to rebuild a server error's stack.
      ...(development ? ["'unsafe-eval'"] : []),
      // Razorpay's window: its script, and the risk check that script loads into the page.
      "https://checkout.razorpay.com",
      "https://cdn.razorpay.com",
      // Cloudflare's security check on Register, Forgot and cash on delivery (ADR 0135).
      "https://challenges.cloudflare.com",
      // Cloudflare's visitor count (ADR 0151), which reports to the address in connect-src.
      "https://static.cloudflareinsights.com",
    ],
    // Next.js writes style attributes into the server's HTML: a photograph's color: transparent.
    ["style-src", "'self'", "'unsafe-inline'"],
    ["img-src", "'self'", "data:", "blob:", ...media, "https://*.razorpay.com"],
    ["font-src", "'self'"],
    [
      "connect-src",
      "'self'",
      "https://*.razorpay.com",
      "https://lumberjack.razorpay.com",
      "https://cloudflareinsights.com",
    ],
    // Razorpay's window is a frame of its own site, and so is the security check's widget.
    [
      "frame-src",
      "https://api.razorpay.com",
      "https://checkout.razorpay.com",
      "https://challenges.cloudflare.com",
    ],
    // Razorpay's redirect mode posts a form to its own site.
    ["form-action", "'self'", "https://api.razorpay.com"],
    ["frame-ancestors", "'none'"],
    ["object-src", "'none'"],
    ["base-uri", "'self'"],
    // Only an https site asks for the upgrade. An http one (next dev, the browser tests, the speed
    // run) has no https, and the upgrade broke its redirects (ADR 0105).
    ...(https ? [["upgrade-insecure-requests"]] : []),
  ]
  return directives.map((directive) => directive.join(" ")).join("; ")
}

type Header = Readonly<{ key: string; value: string }>

/** The headers of every answer, a file of the build included. */
export function assetHeaders(): Header[] {
  return [
    // A browser reads HSTS only over https, so development and the check need no exception.
    { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
    { key: "X-Content-Type-Options", value: "nosniff" },
  ]
}

/** The headers of every answer that can be a document. */
export function securityHeaders(options: SecurityHeaderOptions): Header[] {
  return [
    { key: "Content-Security-Policy", value: contentSecurityPolicy(options) },
    ...assetHeaders(),
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    {
      key: "Permissions-Policy",
      value: "camera=(), microphone=(), geolocation=(), browsing-topics=()",
    },
  ]
}
