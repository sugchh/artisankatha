// The environment rules both env modules apply (04 B.5), living once (B.3
// rule 3): the environment names, the public-URL rule, Cloudflare's Turnstile
// test keys, the image's git SHA, the APP_ENV rule and the demo rule. Each app keeps its own variable schema in
// its env module; only what both apply is here.

export const APP_ENVS = ["development", "test", "production"] as const
export type AppEnv = (typeof APP_ENVS)[number]

// A `demo` source (the seed's demo facts, the About content's unconfirmed
// statements) counts as missing in production, so nothing unconfirmed reaches
// a live page, and as recorded in development and test, so the seed shows
// (03 §11.2 blocker 18): the backend's publish gate and the storefront's
// "How the stall works" read the one rule.
export function demoCountsAsMissing(appEnv: AppEnv): boolean {
  return appEnv === "production"
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "0.0.0.0", "::1", "[::1]"])

// A host on this machine: localhost, a loopback address, or a `.localhost` name.
export function isLocalHost(hostname: string): boolean {
  return LOCAL_HOSTS.has(hostname) || hostname.endsWith(".localhost")
}

// Production URLs and CORS origins are explicit HTTPS on a public host: no
// plain http and no local address.
export function isPublicHttpsUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === "https:" && !isLocalHost(url.hostname)
  } catch {
    return false
  }
}

// An address a page or an email links to: a plain origin and path. A user or a password would
// travel in every link, a query or a fragment breaks the path added after it, and `*` names no
// host. It holds in every APP_ENV, since such a value is a mistake anywhere (ADR 0139).
export function isPlainUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return !url.username && !url.password && !/[?#]/.test(url.href) && !url.hostname.includes("*")
  } catch {
    return false
  }
}

// Cloudflare's published Turnstile test keys, site keys and secrets alike
// (1x…AA always passes, 2x…AB always blocks, 3x…FF forces a challenge, and the
// invisible variants): a digit 1 to 3, an x, a run of zeros and two letters.
// Real keys start with 0x. They belong to development and CI, never to
// production.
const TURNSTILE_TEST_KEY = /^[1-3]x0+[A-Z]{2}$/

export function isTurnstileTestKey(value: string): boolean {
  return TURNSTILE_TEST_KEY.test(value)
}

// The commit an image is built from, which its Dockerfile sets as GIT_SHA from the build argument of
// the same name: the release in each app's error reports (ADR 0150).
export function isGitSha(value: string): boolean {
  return /^[0-9a-f]{40}$/.test(value)
}

// The two settings that decide how a process runs. A blank value counts as unset.
type AppEnvSource = Readonly<{ APP_ENV?: string | undefined; NODE_ENV?: string | undefined }>

// Next.js and Medusa run in production mode under NODE_ENV=production, and Medusa takes prod
// too. Any NODE_ENV but development and test counts here, so a value the store doesn't know
// fails closed. An unset NODE_ENV is development.
export function inProductionMode(nodeEnv: string | undefined): boolean {
  return Boolean(nodeEnv) && nodeEnv !== "development" && nodeEnv !== "test"
}

// The APP_ENV a process runs as: the one it was given, else development. A process in
// production mode that wasn't given one runs as none. Both apps read .env.example only when
// this says development (ADR 0023).
export function runningAppEnv(source: AppEnvSource): string | undefined {
  if (source.APP_ENV) return source.APP_ENV
  return inProductionMode(source.NODE_ENV) ? undefined : "development"
}

// A server in production mode must say which APP_ENV it is, or a container that forgets the
// value would boot on development values. Returns the violation to report, or nothing.
export function appEnvViolation(source: AppEnvSource): string | undefined {
  return runningAppEnv(source) === undefined
    ? `APP_ENV: required when NODE_ENV=${source.NODE_ENV}`
    : undefined
}
