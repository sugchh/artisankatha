import { randomUUID } from "node:crypto"
import http from "node:http"
import https from "node:https"

// Google sign-in for the backend's HTTP tests (ADR 0134, after the old store's ADR-227). Medusa's
// `auth-google` provider calls Google at fixed addresses: the token exchange at
// oauth2.googleapis.com through `fetch`, and the keys at www.googleapis.com through `jwks-rsa`,
// which uses `https.request`. The backend runs in this process, so the suite sends those two calls,
// and only those, to the fake Google of the fakes service (tests/fakes/google) over plain HTTP. The
// provider's own exchange and RS256 check run unchanged. A test plays Google's sign-in page: it
// writes the account's claims into the code the callback carries (`googleCode`).

// Medusa's Google provider loads jwks-rsa as it first checks a token, and jwks-rsa 4 needs jose, an
// ES module. Node 24's own require loads it, but Jest's loader refuses an ES module that a CommonJS
// module requires, and stands in for Node's createRequire too. So the suite hands the provider the
// jwks-rsa that Node's own require loads, reached through process.getBuiltinModule: the real one,
// whose key read still runs, through https.request as below (ADR 0134).
jest.mock("jwks-rsa", () =>
  process.getBuiltinModule("node:module").createRequire(require.resolve("@medusajs/auth-google"))(
    "jwks-rsa"
  )
)

/** A Google account as the fake signs it in: the claims of the `id_token` its code carries. */
export type GoogleClaims = Readonly<{
  sub: string
  email: string
  email_verified?: boolean
  given_name?: string
  family_name?: string
  name?: string
}>

/** A new Google account, a fresh `sub` and email each call. */
export const googleAccount = (claims: Partial<GoogleClaims> = {}): GoogleClaims => ({
  sub: `google-${randomUUID()}`,
  email: `google-${randomUUID()}@example.com`,
  given_name: "Asha",
  family_name: "Sen",
  name: "Asha Sen",
  ...claims,
})

/** The code the fake exchanges for an `id_token` carrying these claims. */
export const googleCode = (claims: GoogleClaims) =>
  Buffer.from(JSON.stringify(claims)).toString("base64url")

/** The fakes service that the HTTP tests' global setup starts, whose fake SES is under /ses. */
function fakesOrigin(): URL {
  const ses = process.env.SES_API_BASE_URL
  if (!ses) throw new Error("no fakes service: the HTTP tests' global setup starts it")
  return new URL(new URL(ses).origin)
}

export type GoogleFake = Readonly<{
  /** The codes the backend exchanged at the token endpoint, in order. */
  exchanges: readonly string[]
  restore: () => void
}>

/** Sends the provider's two Google calls to the fake until `restore`; install before the first sign-in. */
export function reachGoogleFake(): GoogleFake {
  const fakes = fakesOrigin()
  const exchanges: string[] = []
  const previousFetch = globalThis.fetch
  const previousRequest = https.request

  globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    if (url.hostname !== "oauth2.googleapis.com") return previousFetch(input, init)
    exchanges.push(url.searchParams.get("code") ?? "")
    return previousFetch(new URL(`/google${url.pathname}${url.search}`, fakes), init)
  }
  // jwks-rsa calls `https.request(options, callback)` with the host in
  // `options`; every other call goes through untouched, whatever its form.
  https.request = ((...args: Parameters<typeof https.request>) => {
    const [options, callback] = args as unknown as [
      https.RequestOptions,
      (res: http.IncomingMessage) => void,
    ]
    if (options?.hostname !== "www.googleapis.com") return previousRequest(...args)
    return http.request(
      {
        ...options,
        protocol: "http:",
        hostname: fakes.hostname,
        port: fakes.port,
        path: `/google${options.path}`,
      },
      callback
    )
  }) as typeof https.request

  return {
    exchanges,
    restore: () => {
      globalThis.fetch = previousFetch
      https.request = previousRequest
    },
  }
}

/** The booted backend's HTTP client, as @medusajs/test-utils hands it to a suite. */
type Api = Readonly<{
  post: (path: string, body?: unknown, config?: object) => Promise<{ status: number; data: any }>
}>

/**
 * A new account signed in through the fake as the storefront does: the flow started, Google's
 * code exchanged at the callback, the account made from the sign-in, and the token traded for one
 * that names the customer. Answers its bearer header; `headers` carry the publishable key.
 */
export async function signInWithGoogle(
  api: Api,
  headers: Record<string, string>
): Promise<Record<string, string>> {
  const account = googleAccount()
  const { data: started } = await api.post("/auth/customer/google", {}, { headers })
  const state = new URL(started.location).searchParams.get("state")
  const { data } = await api.post(
    `/auth/customer/google/callback?code=${googleCode(account)}&state=${state}`,
    {},
    { headers }
  )
  const registration = { authorization: `Bearer ${data.token}` }
  await api.post("/store/customers", {}, { headers: { ...headers, ...registration } })
  const { data: refreshed } = await api.post("/auth/token/refresh", {}, { headers: registration })
  return { authorization: `Bearer ${refreshed.token}` }
}
