import { createHash } from "node:crypto"

import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import {
  CASH_ON_DELIVERY,
  COD_TURNSTILE_ACTION,
  TURNSTILE_TOKEN_HEADER,
  UNKNOWN_CLIENT_IP,
  isTurnstileTestKey,
  type PaymentAttemptBody,
} from "@artisankatha/shared"

import { config, type TurnstileSettings } from "../config/env"
import { clientIp } from "./client-ip"
import { Refusal } from "./errors"

// Cloudflare's security check (Turnstile) on the three forms a robot would abuse: a cash order
// takes one-of-a-kind pieces off sale until the operator cancels it, and Register and Forgot send
// email (ADR 0135). The storefront's widget hands the shopper's browser a token; this asks
// Cloudflare's siteverify whether the token is good, for the form's action and the store's host.
// When Cloudflare can't be asked, the request is refused, after a second try. Without a secret, in
// development, nothing is checked. Cloudflare's test secrets vouch for any token with a host of
// their own and no action, so those two checks apply to a widget's own secret alone.

/** Where siteverify answers: at Cloudflare's own host, or at the tests' fake. */
export const SITEVERIFY_PATH = "/turnstile/v0/siteverify"
export const SITEVERIFY_URL = `https://challenges.cloudflare.com${SITEVERIFY_PATH}`

const MAX_TOKEN_LENGTH = 2048
const TIMEOUT_MS = 5_000
// A request that never reached Cloudflare, timed out or came back unreadable is asked once more,
// under the same idempotency key, so a first request that did arrive gets its first answer.
const TRIES = 2

/** What one siteverify call checks a token against. */
export type TurnstileCheck = Readonly<{
  secret: string
  /** The storefront's host, which a widget's own answer must name. */
  hostname: string
  /** The action the widget ran as. */
  action: string
  /** Absent: Cloudflare's own siteverify. Set: the tests' fake. */
  url?: string
}>

/**
 * `passed`; `missing_token` when the request carried none worth asking about; `rejected` when
 * Cloudflare refused it, or vouched for another action or host; `unavailable` when Cloudflare
 * couldn't be asked or answered with nonsense; `misconfigured` when it refused the store's secret.
 */
type TurnstileVerdict = "passed" | "missing_token" | "rejected" | "unavailable" | "misconfigured"

const SiteverifyAnswer = z.object({
  success: z.boolean(),
  hostname: z.string().optional(),
  action: z.string().optional(),
  "error-codes": z.array(z.string()).optional(),
})
type SiteverifyAnswer = z.infer<typeof SiteverifyAnswer>

const SECRET_ERRORS = ["invalid-input-secret", "missing-input-secret"]

function tokenOf(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined
  const token = value.trim()
  if (token === "" || token.length > MAX_TOKEN_LENGTH || /[\r\n]/.test(token)) return undefined
  return token
}

// The idempotency key is a UUID v5 of what the token was solved for (the cart of a cash order, the
// email of Register or Forgot) and the token. Asked again about one token for one subject, a retry
// or a second press, Cloudflare plays its first answer back instead of "timeout-or-duplicate".
// The same token for another subject is asked afresh, and refused once spent (the old store's
// ADR-225). A token holds no line break, so the one between the two keeps every pair apart.
const UUID_NAMESPACE_URL = Buffer.from("6ba7b8119dad11d180b400c04fd430c8", "hex")

function idempotencyKeyOf(subject: string, token: string): string {
  const bytes = createHash("sha1")
    .update(UUID_NAMESPACE_URL)
    .update(`${subject}\n${token}`)
    .digest()
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x50
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80
  const hex = bytes.subarray(0, 16).toString("hex")
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join("-")
}

// One siteverify request under its own five-second deadline, the request and its body alike:
// Cloudflare's answer, or nothing when it couldn't be asked or answered with nonsense.
async function askCloudflare(
  url: string,
  body: string,
  fetchImpl: typeof fetch
): Promise<SiteverifyAnswer | undefined> {
  const deadline = new AbortController()
  const timer = setTimeout(() => deadline.abort(), TIMEOUT_MS)
  try {
    const response = await fetchImpl(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
      signal: deadline.signal,
    })
    if (!response.ok) return undefined
    const parsed = SiteverifyAnswer.safeParse(await response.json())
    return parsed.success ? parsed.data : undefined
  } catch {
    return undefined
  } finally {
    clearTimeout(timer)
  }
}

/** Asks Cloudflare about a request's token, solved for a subject, from the shopper's address. */
export async function verifyTurnstile(
  value: unknown,
  subject: string,
  remoteIp: string,
  check: TurnstileCheck,
  fetchImpl: typeof fetch = fetch
): Promise<TurnstileVerdict> {
  const token = tokenOf(value)
  if (token === undefined) return "missing_token"

  const body = JSON.stringify({
    secret: check.secret,
    response: token,
    idempotency_key: idempotencyKeyOf(subject, token),
    ...(remoteIp === UNKNOWN_CLIENT_IP ? {} : { remoteip: remoteIp }),
  })
  let answer: SiteverifyAnswer | undefined
  for (let tried = 0; answer === undefined && tried < TRIES; tried += 1) {
    answer = await askCloudflare(check.url ?? SITEVERIFY_URL, body, fetchImpl)
  }
  if (answer === undefined) return "unavailable"

  if (!answer.success) {
    const codes = answer["error-codes"] ?? []
    return codes.some((code) => SECRET_ERRORS.includes(code)) ? "misconfigured" : "rejected"
  }
  if (isTurnstileTestKey(check.secret)) return "passed"
  return answer.action === check.action &&
    answer.hostname?.toLowerCase() === check.hostname.toLowerCase()
    ? "passed"
    : "rejected"
}

/**
 * What a form's token is checked against: the store's secret, the storefront's host and the
 * form's action. Nothing without a secret: a development store without Cloudflare's keys checks
 * no form (ADR 0135). Production has one, or doesn't start.
 */
export function turnstileCheckFor(
  settings: TurnstileSettings | undefined,
  storefrontUrl: string,
  action: string
): TurnstileCheck | undefined {
  if (!settings) return undefined
  return {
    secret: settings.secretKey,
    hostname: new URL(storefrontUrl).hostname,
    action,
    ...(settings.apiBaseUrl ? { url: `${settings.apiBaseUrl}${SITEVERIFY_PATH}` } : {}),
  }
}

/**
 * The request's token checked for an action and what it was solved for: nothing when Cloudflare
 * vouches for it or the store checks nothing, otherwise the error to answer with. 403
 * turnstile_failed for the shopper. A secret Cloudflare refuses is the store's fault, so it
 * answers 500 in words that name no service, and the log says which setting to fix. The log line
 * holds the verdict alone, never the token.
 */
export async function turnstileRefusal(
  req: Pick<MedusaRequest, "headers" | "scope">,
  subject: string,
  action: string,
  fetchImpl?: typeof fetch
): Promise<Error | undefined> {
  if (config.phase !== "run") throw new Error("no security check in the build phase")
  const check = turnstileCheckFor(config.turnstile, config.storefrontUrl, action)
  if (!check) return undefined
  const verdict = await verifyTurnstile(
    req.headers[TURNSTILE_TOKEN_HEADER],
    subject,
    clientIp(req),
    check,
    fetchImpl
  )
  if (verdict === "passed") return undefined
  const logger = req.scope.resolve(ContainerRegistrationKeys.LOGGER)
  if (verdict === "misconfigured") {
    logger.error("turnstile misconfigured: siteverify refused TURNSTILE_SECRET_KEY")
    return new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "The request could not be completed")
  }
  logger.warn(`turnstile ${verdict}`)
  return new Refusal("turnstile_failed")
}

/**
 * The cash order's check, on POST /store/carts/:id/payment-attempts after its body is parsed: a
 * token Cloudflare vouches for, solved for the cart in the path, or the order is refused before
 * anything is held. Paying online starts on the same route (ADR 0137), and passes untouched.
 * Without a fetch of its own it reads the global one at each request.
 */
export function requireCodTurnstile(fetchImpl?: typeof fetch) {
  return async (
    req: MedusaRequest<PaymentAttemptBody>,
    _res: MedusaResponse,
    next: MedusaNextFunction
  ) => {
    if (req.validatedBody?.provider !== "cod") {
      next()
      return
    }
    try {
      next(await turnstileRefusal(req, req.params.id, COD_TURNSTILE_ACTION, fetchImpl))
    } catch (error) {
      next(error)
    }
  }
}

/**
 * The same check on Medusa's own POST /store/payment-collections/:id/payment-sessions, for a
 * session with the cash provider: a cash order placed through Medusa's own routes needs a token
 * Cloudflare vouches for too, solved for the payment collection (ADR 0135). The storefront never
 * opens a cash session there, and the order hook refuses Medusa's completion without a live payment
 * attempt (ADR 0137).
 */
export function requireCashSessionTurnstile(fetchImpl?: typeof fetch) {
  return async (
    req: MedusaRequest<{ provider_id?: unknown }>,
    _res: MedusaResponse,
    next: MedusaNextFunction
  ) => {
    if (req.body?.provider_id !== CASH_ON_DELIVERY) {
      next()
      return
    }
    try {
      next(await turnstileRefusal(req, req.params.id, COD_TURNSTILE_ACTION, fetchImpl))
    } catch (error) {
      next(error)
    }
  }
}
