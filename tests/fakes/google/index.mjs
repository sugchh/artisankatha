// The Google sign-in stub (04 F.7, F.9, ADR-226, ADR-227), mounted under
// /google by server.mjs: the two calls Medusa's `auth-google` provider makes
// to Google on the server, at the paths of Google's own hosts. POST
// /google/token is the token exchange of oauth2.googleapis.com/token, and
// GET /google/oauth2/v3/certs the JWKS of www.googleapis.com, which the
// provider verifies the `id_token` against. The fake signs with an RSA key
// of its own, made at start, under Google's issuer and the caller's client
// id as the audience, so the provider's real verification runs.
//
// There is no Google sign-in page here. A test plays it: it sends the
// browser, or the storefront's callback, back with a `code` it wrote itself,
// the base64url of the JSON claims the `id_token` is to carry (`sub`,
// `email`, `email_verified`, `name`, `given_name`, `family_name`). Every
// claim but `sub` and `email` is optional, `email_verified` defaulting to
// true; a code that is not such JSON is refused as Google refuses a code it
// never issued (400 `invalid_grant`).

import { generateKeyPairSync, randomUUID, sign } from "node:crypto"

const ISSUER = "https://accounts.google.com"
const KID = `google-fake-${randomUUID()}`
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 })
const JWK = { ...publicKey.export({ format: "jwk" }), kid: KID, use: "sig", alg: "RS256" }

const base64url = (value) => Buffer.from(JSON.stringify(value)).toString("base64url")

/** The claims a test wrote into its code, or null for a code that names none. */
function claimsOf(code) {
  try {
    const claims = JSON.parse(Buffer.from(String(code), "base64url").toString("utf8"))
    return typeof claims?.sub === "string" && typeof claims?.email === "string" ? claims : null
  } catch {
    return null
  }
}

function idToken(claims, clientId) {
  const now = Math.floor(Date.now() / 1000)
  const payload = {
    email_verified: true,
    ...claims,
    iss: ISSUER,
    aud: clientId,
    iat: now,
    exp: now + 3600,
  }
  const input = `${base64url({ alg: "RS256", typ: "JWT", kid: KID })}.${base64url(payload)}`
  return `${input}.${sign("RSA-SHA256", Buffer.from(input), privateKey).toString("base64url")}`
}

function json(response, status, body) {
  response.writeHead(status, { "content-type": "application/json" })
  response.end(JSON.stringify(body))
}

async function formOf(request) {
  let body = ""
  for await (const chunk of request) body += chunk
  return new URLSearchParams(body)
}

export async function google(request, response, url) {
  const path = url.pathname.slice("/google".length)
  if (request.method === "GET" && path === "/oauth2/v3/certs") {
    json(response, 200, { keys: [JWK] })
    return
  }
  if (request.method === "POST" && path === "/token") {
    // `auth-google` 2.21.1 sends the exchange's parameters in the query
    // string with no body; Google's documented form body is read too.
    const form = await formOf(request)
    const param = (name) => url.searchParams.get(name) ?? form.get(name)
    const claims = claimsOf(param("code"))
    if (param("grant_type") !== "authorization_code" || !param("client_id") || !claims) {
      json(response, 400, { error: "invalid_grant", error_description: "Bad Request" })
      return
    }
    json(response, 200, {
      access_token: `fake-access-${randomUUID()}`,
      expires_in: 3599,
      token_type: "Bearer",
      scope: "openid email profile",
      id_token: idToken(claims, param("client_id")),
    })
    return
  }
  json(response, 404, { error: "no Google fake answers this path" })
}
