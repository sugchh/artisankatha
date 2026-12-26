import { createHash, randomUUID } from "node:crypto"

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
import { RESET_LINK_PATH, type PasswordLinkDTO } from "@artisankatha/shared"

import { config } from "../config/env"
import { createAccountEmailSender, type AccountEmailSender } from "../modules/email/account"
import {
  bearerClaims,
  passwordIdentityOf,
  underEmailLock,
  type PasswordIdentity,
} from "./password-identity"
import { captureError } from "./sentry"

// The store's rules on the password routes and on every Store route a shopper's token reaches
// (ADR 0131): the password link sent straight through SES, the link read without spending it, and the
// token of a session that is over refused.

/** Medusa's token signing settings, as its own routes read them. */
function jwtSettings(container: MedusaContainer) {
  return container.resolve(ContainerRegistrationKeys.CONFIG_MODULE).projectConfig.http
}

/** The claims of a password link's token, which Medusa's reset signs with the store's JWT secret. */
type ResetClaims = Readonly<{
  purpose?: unknown
  entity_id?: unknown
  jti?: unknown
  iat?: unknown
}>

/** A password link's token as read: its email, its single-use `jti`, and the second it was made in. */
type PasswordLink = Readonly<{ email: string; jti: string; issuedAt: number }>

/** Medusa's own refusal of a link: 401 "Invalid token". */
export const invalidLink = () => new MedusaError(MedusaError.Types.UNAUTHORIZED, "Invalid token")

/**
 * The password link a request carries as its bearer token, the token's signature, expiry and
 * purpose checked before any read of the database, never spent. Anything else is refused as
 * Medusa's own check refuses it.
 */
export function passwordLinkOf(req: Pick<MedusaRequest, "headers" | "scope">): PasswordLink {
  const claims = bearerClaims(req) as ResetClaims | null
  if (
    claims?.purpose !== "reset" ||
    typeof claims.entity_id !== "string" ||
    typeof claims.jti !== "string"
  ) {
    throw invalidLink()
  }
  return { email: claims.entity_id, jti: claims.jti, issuedAt: Number(claims.iat ?? 0) }
}

/**
 * Whether a password sign-in is a shopper's account: neither a registration nobody finished nor the
 * Admin's, whose password the shop never changes (ADR 0093).
 */
const isShoppers = (identity: PasswordIdentity | null) =>
  Boolean(identity?.customer_id) && !identity?.user_id

/** Refuses a link for any sign-in but a shopper's, whatever link comes. */
export async function requireShoppersLink(container: MedusaContainer, email: string) {
  if (!isShoppers(await passwordIdentityOf(container, email))) throw invalidLink()
}

/**
 * A password sign-in's live link, one row or none, and when its password was last saved. Medusa 2.23.1
 * reads the first and its types leave it out, so `account-password.spec.ts` is what says that an
 * upgrade changed it.
 */
type PasswordSignIn = Readonly<{
  password_reset_tokens: readonly Readonly<{ token_hash: string }>[]
  provider_metadata?: Readonly<{ password_updated_at?: unknown }> | null
}>

/**
 * What became of a password link, read from Medusa's own row for the live one and never spent (ADR
 * 0215). Without its row, a password saved in the link's own second or later says it is used: the
 * link was made in whole seconds, so a fast save shares its second. Otherwise another live link has
 * its place. One that Save refuses for any other reason is refused here too, such as one spent by a
 * save that stopped before the password was written.
 */
export async function passwordLinkState(
  container: MedusaContainer,
  { email, jti, issuedAt }: PasswordLink
): Promise<PasswordLinkDTO["link"]> {
  await requireShoppersLink(container, email)
  const [login] = (await container
    .resolve(Modules.AUTH)
    .listProviderIdentities(
      { provider: "emailpass", entity_id: email },
      { relations: ["password_reset_tokens"] }
    )) as unknown as PasswordSignIn[]
  const { password_reset_tokens: live, provider_metadata } = login!
  // Medusa keeps the SHA-256 of the token's id, never the id.
  const hash = createHash("sha256").update(jti).digest("hex")
  if (live.some(({ token_hash }) => token_hash === hash)) return "live"
  const savedAt = provider_metadata?.password_updated_at
  if (typeof savedAt === "string" && issuedAt <= Math.floor(Date.parse(savedAt) / 1000)) {
    return "used"
  }
  if (live.length > 0) return "replaced"
  throw invalidLink()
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
 * logged by its kind alone, and goes to Sentry: the shopper is never told that no link went.
 */
export async function sendPasswordLink(container: MedusaContainer, email: string): Promise<void> {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    if (!isShoppers(await passwordIdentityOf(container, email))) return
    // Medusa ends the earlier token and makes the new one in two steps, so two at once would leave
    // two links live.
    const { jti } = await underEmailLock(container, email, () =>
      container
        .resolve(Modules.AUTH)
        .createPasswordResetToken({ entity_id: email, provider: "emailpass" })
    )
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
    captureError(error, { label: "email_not_sent", template: "password-reset" })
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

/**
 * Whether a session is over: the sign-in that its token came from no longer signs in to the account, or the
 * account's password was saved after it was issued.
 *
 * The password's time is on its own sign-in: the token's, or, for a token from another way in, such as
 * Google, the password sign-in of the account that the token names. An account without a password has none.
 */
async function hasEnded(
  container: MedusaContainer,
  {
    identityId,
    customerId,
    iat,
  }: Readonly<{ identityId: string; customerId: string; iat: unknown }>
): Promise<boolean> {
  const auth = container.resolve(Modules.AUTH)
  const [own] = await auth.listProviderIdentities(
    { auth_identity_id: identityId },
    { relations: ["auth_identity"] }
  )
  if (own?.auth_identity?.app_metadata?.customer_id !== customerId) return true
  const savedAt =
    own.provider === "emailpass"
      ? own.provider_metadata?.password_updated_at
      : await passwordSavedAt(container, customerId)
  return typeof savedAt === "string" && Number(iat ?? 0) < Math.floor(Date.parse(savedAt) / 1000)
}

/** When an account's password was last saved, as its password sign-in keeps it, or undefined for none. */
async function passwordSavedAt(container: MedusaContainer, customerId: string): Promise<unknown> {
  const identities = await container
    .resolve(Modules.AUTH)
    .listAuthIdentities(
      { app_metadata: { customer_id: customerId } },
      { relations: ["provider_identities"] }
    )
  const login = identities
    .flatMap((identity) => identity.provider_identities ?? [])
    .find((each) => each.provider === "emailpass")
  return login?.provider_metadata?.password_updated_at
}

/** A shopper's token as Medusa signed it: whose it is, and when it was issued. */
type CustomerClaims = Readonly<{
  actor_type?: unknown
  actor_id?: unknown
  auth_identity_id?: unknown
  iat?: unknown
}>

/**
 * On every Store route: a shopper's token whose session is over answers 401, and the storefront sends the
 * shopper to Sign in. One is over once the account is closed, since its sign-ins are erased with it (ADR
 * 0217), and once the account's password was saved after the token was issued, so a password link signs the
 * account out everywhere (ADR 0131), a Google sign-in joined to it too (ADR 0136). The token is read here
 * as Medusa reads it, whichever runs first; a request without a shopper's token, or with one that names no
 * account yet, passes untouched. Both facts are on the sign-ins' own rows, which no Store route writes.
 */
export async function refuseEndedSessions(
  req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) {
  const { actor_id, auth_identity_id, iat } = (bearerClaims(req) ?? {}) as CustomerClaims
  if (typeof actor_id !== "string" || !actor_id) return next()
  if (typeof auth_identity_id !== "string") return next()
  if (await hasEnded(req.scope, { identityId: auth_identity_id, customerId: actor_id, iat })) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Unauthorized")
  }
  next()
}
