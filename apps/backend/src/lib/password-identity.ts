import { createHash } from "node:crypto"

import { getAuthContextFromJwtToken, type MedusaRequest } from "@medusajs/framework/http"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { EMAIL_CODE, normalizeEmail } from "@artisankatha/shared"

// An email's password sign-in, as the account routes weigh it (ADR 0130), what a Google sign-in
// holds (ADR 0134), and the token a request carries. Emailpass keys its sign-in by the email
// itself, which every route lowercases first, so one lookup finds it. A sign-in with an account, an
// Admin user or a confirmed code holds its email for good. One with none of the three is a
// registration nobody finished, and the next Register of that email replaces it.

export type PasswordIdentity = Readonly<{
  auth_identity_id: string
  /** The shopper's account it signs in to, once there is one. */
  customer_id: string | undefined
  /** The Admin user it signs in to, when the email is the Admin's. */
  user_id: string | undefined
  /** Whether its emailed code was ever confirmed. */
  confirmed: boolean
}>

const named = (value: unknown) => (typeof value === "string" && value ? value : undefined)

/** The password sign-in registered with an email, if any. */
export async function passwordIdentityOf(
  container: MedusaContainer,
  email: string
): Promise<PasswordIdentity | null> {
  const auth = container.resolve(Modules.AUTH)
  const [login] = await auth.listProviderIdentities(
    { provider: "emailpass", entity_id: email },
    { relations: ["auth_identity"] }
  )
  if (!login?.auth_identity) return null
  // The emailed code's rows alone: Medusa has a provider of its own, which the store never offers.
  const verifications = await auth.listAuthVerifications({
    auth_identity_id: login.auth_identity.id,
    entity_id: email,
    entity_type: EMAIL_CODE.entity_type,
    code_provider: EMAIL_CODE.provider,
  })
  const names = login.auth_identity.app_metadata ?? {}
  return {
    auth_identity_id: login.auth_identity.id,
    customer_id: named(names.customer_id),
    user_id: named(names.user_id),
    confirmed: verifications.some((verification) => Boolean(verification.verified_at)),
  }
}

/** Whether a sign-in holds its email for good: an account, the Admin's, or a confirmed code. */
export function holdsItsEmail(identity: PasswordIdentity): boolean {
  return Boolean(identity.customer_id || identity.user_id || identity.confirmed)
}

/**
 * The lock every account route takes for an email, so two tabs can't interleave on it. The email is
 * hashed, as the limits on tries hash theirs (ADR 0091): the lock's name is a key in Redis, and
 * Medusa logs it when it can't renew the lock.
 */
export async function underEmailLock<T>(
  container: MedusaContainer,
  email: string,
  job: () => Promise<T>
): Promise<T> {
  const key = `customer-email:${createHash("sha256").update(email).digest("hex")}`
  return container.resolve(Modules.LOCKING).execute(key, job, { timeout: EMAIL_LOCK_SECONDS })
}

/** How long an account route waits for an email's lock, in seconds. */
const EMAIL_LOCK_SECONDS = 10

/**
 * The claims of a token for a kind of account, from an Authorization header's value, its signature
 * and expiry checked as Medusa's own check on a route checks them, or null for none.
 */
export function tokenClaims(
  container: MedusaContainer,
  authorization: string | undefined,
  actorType = "customer"
): Readonly<Record<string, unknown>> | null {
  const { http } = container.resolve(ContainerRegistrationKeys.CONFIG_MODULE).projectConfig
  return getAuthContextFromJwtToken(
    authorization,
    http.jwtSecret as string,
    ["bearer"],
    [actorType],
    http.jwtPublicKey,
    http.jwtVerifyOptions ?? http.jwtOptions
  ) as Readonly<Record<string, unknown>> | null
}

/**
 * The claims of a request's bearer token for a kind of account, or null for none. A middleware
 * reads it here whether or not Medusa's own check on the route has run yet.
 */
export function bearerClaims(
  req: Pick<MedusaRequest, "headers" | "scope">,
  actorType = "customer"
): Readonly<Record<string, unknown>> | null {
  return tokenClaims(req.scope, req.headers.authorization, actorType)
}

/**
 * The providers of every sign-in that names a customer. A password sign-in and a Google sign-in
 * that joined it are separate sign-ins, each naming the customer (ADR 0134).
 */
export async function signInProvidersOf(
  container: MedusaContainer,
  customerId: string
): Promise<string[]> {
  const identities = await container
    .resolve(Modules.AUTH)
    .listAuthIdentities(
      { app_metadata: { customer_id: customerId } },
      { relations: ["provider_identities"] }
    )
  return identities.flatMap((identity) =>
    (identity.provider_identities ?? []).map((each) => each.provider)
  )
}

/** The email a sign-in registered with: its emailpass login's own, or undefined for none. */
export async function registeredEmailOf(
  container: MedusaContainer,
  authIdentityId: string
): Promise<string | undefined> {
  const [login] = await container
    .resolve(Modules.AUTH)
    .listProviderIdentities({ provider: "emailpass", auth_identity_id: authIdentityId })
  return login?.entity_id
}

/**
 * A sign-in as the account route reads it: a password sign-in's email, or the email Google verified
 * with the profile's names. A password sign-in's names come from Register's form.
 */
export type SignIn =
  | Readonly<{ provider: "emailpass"; email: string }>
  | Readonly<{
      provider: "google"
      email: string
      names: Readonly<{ first_name?: string; last_name?: string }>
    }>

/** A value of a Google profile, trimmed, or undefined for none. */
const profileValue = (value: unknown) =>
  typeof value === "string" && value.trim() ? value.trim() : undefined

/**
 * What a sign-in holds: emailpass's own email, or the email Google verified, lowercased as every
 * account route has it, with the profile's names. Medusa's Google provider keeps the profile as the
 * sign-in is first made, and refuses an email Google hasn't verified. Undefined for neither.
 */
export async function signInOf(
  container: MedusaContainer,
  authIdentityId: string
): Promise<SignIn | undefined> {
  const logins = await container
    .resolve(Modules.AUTH)
    .listProviderIdentities({ auth_identity_id: authIdentityId })
  const password = logins.find((login) => login.provider === "emailpass")
  if (password) return { provider: "emailpass", email: password.entity_id }
  const profile = logins.find((login) => login.provider === "google")?.user_metadata ?? {}
  if (typeof profile.email !== "string" || !profile.email.trim()) return undefined
  return {
    provider: "google",
    email: normalizeEmail(profile.email),
    names: {
      first_name: profileValue(profile.given_name),
      last_name: profileValue(profile.family_name),
    },
  }
}

/**
 * Whether Google vouches for an email: one it hosts, a Gmail address. For any other address,
 * Google's "verified" says the address was checked once, so someone who held it before could still
 * sign in to Google with it (ADR 0134).
 */
export function googleHosts(email: string): boolean {
  return /@(gmail|googlemail)\.com$/.test(email)
}
