import { randomUUID } from "node:crypto"

import {
  type MedusaNextFunction,
  type MedusaRequest,
  type MedusaResponse,
} from "@medusajs/framework/http"
import type { MedusaContainer } from "@medusajs/framework/types"
import {
  ContainerRegistrationKeys,
  MedusaError,
  Modules,
  generateJwtToken,
} from "@medusajs/framework/utils"
import { RESET_LINK_PATH } from "@artisankatha/shared"

import { config } from "../config/env"
import { createAccountEmailSender, type AccountEmailSender } from "../modules/email/account"
import { bearerClaims, passwordIdentityOf } from "./password-identity"

// The store's rules on the password routes and on every Store route a shopper's token reaches
// (ADR 0131): the password link sent straight through SES, the link read without spending it, and a
// token issued before a password was saved refused.

/** Medusa's token signing settings, as its own routes read them. */
function jwtSettings(container: MedusaContainer) {
  return container.resolve(ContainerRegistrationKeys.CONFIG_MODULE).projectConfig.http
}

/** The claims of a password link's token, which Medusa's reset signs with the store's JWT secret. */
type ResetClaims = Readonly<{ purpose?: unknown; entity_id?: unknown; jti?: unknown }>

/**
 * The live password link a request carries as its bearer token: its email and its single-use
 * `jti`, the token's signature, expiry and purpose checked, never spent. Anything else is refused
 * as Medusa's own check refuses it: 401 "Invalid token".
 */
export function passwordLinkOf(
  req: Pick<MedusaRequest, "headers" | "scope">
): Readonly<{ email: string; jti: string }> {
  const claims = bearerClaims(req) as ResetClaims | null
  if (
    claims?.purpose !== "reset" ||
    typeof claims.entity_id !== "string" ||
    typeof claims.jti !== "string"
  ) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Invalid token")
  }
  return { email: claims.entity_id, jti: claims.jti }
}

let sender: AccountEmailSender | undefined

/** The account emails' sender, made once, on the backend's SES settings. */
function accountEmails(container: MedusaContainer): AccountEmailSender {
  if (config.phase !== "run" || !config.email) throw new Error("no SES settings")
  sender ??= createAccountEmailSender(
    config.email,
    config.storefrontUrl,
    container.resolve(ContainerRegistrationKeys.LOGGER)
  )
  return sender
}

/**
 * Emails a password link to an email's shopper, once the answer has gone: Medusa makes the link's
 * single-use token, which lives 15 minutes and replaces any earlier one, and SES takes the email.
 * Nothing goes to an email without a shopper's account (an unknown email, a registration nobody
 * finished) or to the Admin's, whose password the shop never changes (ADR 0093). A failure is
 * logged by its kind alone.
 */
export async function sendPasswordLink(container: MedusaContainer, email: string): Promise<void> {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const identity = await passwordIdentityOf(container, email)
    if (!identity?.customer_id || identity.user_id) return
    const { jti } = await container
      .resolve(Modules.AUTH)
      .createPasswordResetToken({ entity_id: email, provider: "emailpass" })
    const http = jwtSettings(container)
    const token = generateResetToken(email, jti, http)
    const resetUrl = new URL(`${RESET_LINK_PATH}/${token}`, storefrontUrl()).href
    await accountEmails(container).send({
      id: `reset_${randomUUID().replaceAll("-", "")}`,
      to: email,
      channel: "email",
      template: "password-reset",
      data: { reset_url: resetUrl },
    })
  } catch (error) {
    logger.warn(`password link not sent kind=${error instanceof Error ? error.name : "unknown"}`)
  }
}

function storefrontUrl(): string {
  if (config.phase !== "run") throw new Error("no storefront URL in the build phase")
  return config.storefrontUrl
}

/** The link's token, signed as Medusa's own reset signs it, so Medusa's checks read it alike. */
function generateResetToken(
  email: string,
  jti: string,
  http: ReturnType<typeof jwtSettings>
): string {
  return generateJwtToken(
    { entity_id: email, provider: "emailpass", actor_type: "customer", purpose: "reset" },
    {
      secret: http.jwtSecret as string,
      expiresIn: `${RESET_TOKEN_SECONDS}s`,
      jwtOptions: { ...http.jwtOptions, jwtid: jti },
    }
  )
}

/** Medusa's own life for a reset token, which its token row keeps too. */
const RESET_TOKEN_SECONDS = 15 * 60

/** A shopper's token as Medusa signed it: whose it is, and when it was issued. */
type CustomerClaims = Readonly<{
  actor_type?: unknown
  actor_id?: unknown
  auth_identity_id?: unknown
  iat?: unknown
}>

/**
 * On every Store route: a shopper's token issued before the account's password was last saved
 * answers 401, so a password link signs the account out everywhere (ADR 0131), and the storefront
 * sends the shopper to Sign in. The token is read here as Medusa reads it, whichever runs first; a
 * request without a shopper's token, or with one that names no account yet, passes untouched.
 * Medusa keeps the time on the sign-in's own row, which no Store route writes.
 */
export async function refuseTokensBeforeReset(
  req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) {
  const claims = bearerClaims(req) as CustomerClaims | null
  if (!claims?.actor_id || typeof claims.auth_identity_id !== "string") return next()
  const [login] = await req.scope
    .resolve(Modules.AUTH)
    .listProviderIdentities(
      { provider: "emailpass", auth_identity_id: claims.auth_identity_id },
      { select: ["provider_metadata"] }
    )
  const savedAt = login?.provider_metadata?.password_updated_at
  if (
    typeof savedAt === "string" &&
    Number(claims.iat ?? 0) < Math.floor(Date.parse(savedAt) / 1000)
  ) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Unauthorized")
  }
  next()
}
