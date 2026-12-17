import { randomInt, randomUUID } from "node:crypto"

import { CLIENT_IP_HEADER, EMAIL_CODE, TURNSTILE_TOKEN_HEADER } from "@artisankatha/shared"

import { codeIn } from "./ses"
import { PASSING_TOKEN } from "./turnstile"

/** The booted backend's HTTP client, as the test runner hands it to a suite. */
type Api = Readonly<{
  post: (path: string, body?: unknown, config?: object) => Promise<{ status: number; data: any }>
}>

/** A request's config: its headers, and every answer handed back rather than thrown. */
export type Caller = { headers: Record<string, string>; validateStatus: () => boolean }

/** An address the storefront forwards as the shopper's, new each call, so no limit carries over. */
export const clientIp = () => `10.${randomInt(0, 256)}.${randomInt(0, 256)}.${randomInt(1, 255)}`

/** A new shopper's email and Indian mobile number. */
export const shopper = () => ({
  email: `shopper-${randomUUID()}@example.com`,
  phone: `+919${randomInt(100_000_000, 999_999_999)}`,
})

const ACCOUNT_PASSWORD = "quiet-lantern-river"

/**
 * A new account, made as Register makes it: the sign-in, its emailed code read from the fake SES
 * and confirmed (ADR 0130), the account, then a sign-in through the store's own Sign in route.
 * `headers` carry the publishable key. Answers the header that carries the account's token. A call
 * that fails throws a sentence naming it and its answer: an HTTP client's own error holds its
 * request and response, which Jest's worker can't pass to the runner.
 */
export async function accountHolder(
  api: Api,
  headers: Record<string, string>,
  email = shopper().email
): Promise<Record<string, string>> {
  const credentials = { email, password: ACCOUNT_PASSWORD }
  const ip = clientIp()
  const bearer = (token: string) => ({ authorization: `Bearer ${token}` })
  const call = async (path: string, body: unknown, extra: Record<string, string> = {}) => {
    const answer = await api.post(path, body, {
      headers: { [CLIENT_IP_HEADER]: ip, ...extra },
      validateStatus: () => true,
    })
    if (answer.status >= 300) {
      throw new Error(`${path} answered ${answer.status}: ${answer.data?.message ?? ""}`)
    }
    return answer.data
  }
  const { token } = await call("/auth/customer/emailpass/register", credentials, {
    [TURNSTILE_TOKEN_HEADER]: PASSING_TOKEN,
  })
  const code = {
    entity_id: email,
    entity_type: EMAIL_CODE.entity_type,
    code_provider: EMAIL_CODE.provider,
  }
  await call("/auth/verification/request", code, bearer(token))
  const typed = { code: await codeIn(email), code_provider: EMAIL_CODE.provider }
  await call("/auth/verification/confirm", typed, bearer(token))
  const names = { first_name: "Asha", last_name: "Sen" }
  await call("/store/customers", names, { ...headers, ...bearer(token) })
  const signedIn = await call("/auth/customer/emailpass", credentials)
  return bearer(signedIn.token)
}
