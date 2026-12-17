// Google for the browser tests' backend (ADR 0134). Medusa's Google provider calls Google at fixed
// addresses that no setting changes: the token exchange at oauth2.googleapis.com through fetch, and
// the keys at www.googleapis.com through https.request. backend.sh preloads this file into the
// backend it starts, and only there, so those two calls, and no other, go to the fake Google at
// FAKES (tests/fakes/google) over plain HTTP. The provider's own exchange and key check run
// unchanged. The backend's HTTP tests do the same in their own process (helpers/google.ts). Round
// 4's Docker stack reaches the fake by name and a test certificate instead, as the old store did.
import http from "node:http"
import https from "node:https"

// Never in production: production refuses the fake client's values too, so this fails twice.
if (process.env.NODE_ENV === "production" || process.env.APP_ENV === "production") {
  throw new Error("google.mjs sends Google's calls to the tests' fake: never in production")
}
if (!process.env.FAKES) throw new Error("google.mjs needs FAKES, the address of the fakes")
const fakes = new URL(process.env.FAKES)
const realFetch = globalThis.fetch
const realRequest = https.request

globalThis.fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input))
  if (url.hostname !== "oauth2.googleapis.com") return realFetch(input, init)
  return realFetch(new URL(`/google${url.pathname}${url.search}`, fakes), init)
}

https.request = (...args) => {
  const [options, callback] = args
  if (options?.hostname !== "www.googleapis.com") return realRequest(...args)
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
}
