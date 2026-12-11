import { describe, expect, it } from "vitest"

import { assetHeaders, contentSecurityPolicy, securityHeaders } from "./security-headers"

// The old store's policy and headers, which next.config.ts sends on every answer that can be a
// document: the exact policy with the build's media origin, React's eval on the development
// server alone (Next.js's guide), and HSTS, nosniff, the referrer policy and the permissions
// policy beside it. The build's own files take HSTS and nosniff alone.

const PRODUCTION_CSP =
  "default-src 'self'; " +
  "script-src 'self' 'unsafe-inline' https://checkout.razorpay.com https://cdn.razorpay.com https://challenges.cloudflare.com https://static.cloudflareinsights.com; " +
  "style-src 'self' 'unsafe-inline'; " +
  "img-src 'self' data: blob: https://media.artisankatha.com https://*.razorpay.com; " +
  "font-src 'self'; " +
  "connect-src 'self' https://*.razorpay.com https://lumberjack.razorpay.com https://cloudflareinsights.com; " +
  "frame-src https://api.razorpay.com https://checkout.razorpay.com https://challenges.cloudflare.com; " +
  "form-action 'self' https://api.razorpay.com; " +
  "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; upgrade-insecure-requests"

// Each call names the site's address, since the policy reads its scheme (ADR 0105).
const SITE = "https://artisankatha.com"

// The old policy less Cloudflare's hosts: the bot check's (slice 55) and the visitor count's
// (slice 79). Each slice takes its lines out of here, and then this is the old policy (ADR 0105).
const TODAYS_CSP = PRODUCTION_CSP.replaceAll(" https://challenges.cloudflare.com", "")
  .replace(" https://static.cloudflareinsights.com", "")
  .replace(" https://cloudflareinsights.com", "")

describe("contentSecurityPolicy", () => {
  it("is the E.1 policy with the media URL's origin, path and all, for a built server", () => {
    expect(
      contentSecurityPolicy({
        siteUrl: SITE,
        mediaUrl: "https://media.artisankatha.com/products/",
        development: false,
      })
    ).toBe(TODAYS_CSP)
  })

  it("names the local file store of development and CI by its origin, port included", () => {
    expect(
      contentSecurityPolicy({
        siteUrl: SITE,
        mediaUrl: "http://media.localhost:9000",
        development: false,
      })
    ).toContain("img-src 'self' data: blob: http://media.localhost:9000 https://*.razorpay.com;")
  })

  it.skip("slice 33: names each origin of a development machine that keeps new uploads on R2 (ADR-116)", () => {
    expect(
      contentSecurityPolicy({
        siteUrl: SITE,
        mediaUrl: "http://localhost:9000,https://pub-example.r2.dev",
        development: true,
      })
    ).toContain(
      "img-src 'self' data: blob: http://localhost:9000 https://pub-example.r2.dev https://*.razorpay.com;"
    )
  })

  it("allows eval on the development server alone, for React's debugging", () => {
    expect(
      contentSecurityPolicy({
        siteUrl: SITE,
        mediaUrl: "https://media.artisankatha.com",
        development: true,
      })
    ).toBe(
      TODAYS_CSP.replace(
        "script-src 'self' 'unsafe-inline'",
        "script-src 'self' 'unsafe-inline' 'unsafe-eval'"
      )
    )
  })

  it("asks no upgrade to https on a site served over http, which has no https (ADR 0105)", () => {
    expect(
      contentSecurityPolicy({
        siteUrl: "http://localhost:3000",
        mediaUrl: "https://media.artisankatha.com",
        development: false,
      })
    ).toBe(TODAYS_CSP.replace("; upgrade-insecure-requests", ""))
  })

  it("names no media origin when the build has none", () => {
    expect(
      contentSecurityPolicy({ siteUrl: SITE, mediaUrl: undefined, development: false })
    ).toContain("img-src 'self' data: blob: https://*.razorpay.com;")
  })
})

describe("assetHeaders", () => {
  it("sends HSTS preload and nosniff, and no policy a browser applies to a document alone", () => {
    expect(assetHeaders()).toEqual([
      { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
      { key: "X-Content-Type-Options", value: "nosniff" },
    ])
  })
})

describe("securityHeaders", () => {
  it("sends the policy, HSTS preload, nosniff, the referrer policy and the permissions policy", () => {
    expect(
      securityHeaders({
        siteUrl: SITE,
        mediaUrl: "https://media.artisankatha.com",
        development: false,
      })
    ).toEqual([
      { key: "Content-Security-Policy", value: TODAYS_CSP },
      { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      {
        key: "Permissions-Policy",
        value: "camera=(), microphone=(), geolocation=(), browsing-topics=()",
      },
    ])
  })
})
