import { SITEVERIFY_PATH } from "../../src/lib/turnstile"

// Cloudflare's siteverify for the HTTP tests (ADR 0135). The backend runs under Cloudflare's
// always-pass test secret (setup.js), and asks the fake Cloudflare that fakes-start.mjs starts,
// which vouches for any token as the live endpoint vouched for the test secret's: success, a test
// host of its own and no action. So a request passes with any token, and none without one.
// REFUSED_TOKEN plays a token Cloudflare refuses, which the test secret never does: a suite that
// sends it answers siteverify in the process with answerSiteverify, which passes every other call
// on. The old store's helper of the same name answered every token that way.

/** The token Cloudflare's test widget hands the storefront. */
export const PASSING_TOKEN = "XXXX.DUMMY.TOKEN.XXXX"
export const REFUSED_TOKEN = "refused-by-cloudflare"

/** Answers siteverify in the process until the returned function restores `fetch`. */
export function answerSiteverify(): () => void {
  const passThrough = globalThis.fetch
  const spy = jest
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (input: string | URL | Request, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input)
      if (!url.endsWith(SITEVERIFY_PATH)) return passThrough(input, init)
      const { response } = JSON.parse(String(init?.body)) as { response: string }
      const answer =
        response === REFUSED_TOKEN
          ? { success: false, "error-codes": ["invalid-input-response"] }
          : {
              success: true,
              "error-codes": [],
              challenge_ts: new Date().toISOString(),
              hostname: "example.com",
              metadata: { result_with_testing_key: true },
            }
      return Response.json(answer)
    })
  return () => spy.mockRestore()
}
