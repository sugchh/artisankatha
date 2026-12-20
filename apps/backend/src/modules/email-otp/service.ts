import crypto from "node:crypto"

import { EMAIL_CODE, normalizeEmail } from "@artisankatha/shared"
import type {
  AuthTypes,
  Context,
  IAuthVerificationProvider,
  Logger,
  ModulesSdkTypes,
} from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"

import type { EmailSettings } from "../../config/env"
import { Refusal } from "../../lib/errors"
import { captureError } from "../../lib/sentry"
import { createAccountEmailSender, type AccountEmailSender } from "../email/account"

// The `email-otp` verification provider (ADR 0130): the code that proves a new shopper holds the
// email before the account is made, in Medusa's own verification flow. POST
// /auth/verification/request reaches `request`, which emails a fresh code, and POST
// /auth/verification/confirm reaches `confirm`. Medusa's `authVerificationsPerActor` holds back a
// customer's token until the code is confirmed. The rules are the shared EMAIL_CODE's, which
// Register's code step says: a code from `crypto.randomInt`, kept only as an HMAC-SHA256 under
// OTP_HASH_SECRET and compared in constant time; ten minutes to live, five tries, a minute between
// sends and five sends an hour, each identity's calls taken in turn under a Postgres advisory lock.
// The code goes straight through SES within five seconds. A send that fails or runs out of time
// throws inside the transaction, so the new code is rolled back and the shopper reads
// `security_email_unavailable`. A send refused for its pace is `rate_limited` with `retry_after`,
// and a code refused at confirm is `verification_required` with the reason. An email already
// confirmed is answered as confirmed, so a retry after the account couldn't be made can make it.
// The code is never returned (Medusa publishes the answer on its event bus), kept or logged: it
// leaves only in the email.

type InternalService = ModulesSdkTypes.IMedusaInternalService<any>

type InjectedDependencies = Readonly<{
  authIdentityService: InternalService
  authVerificationService: InternalService
  logger: Logger
}>

export type EmailOtpOptions = Readonly<{
  /** OTP_HASH_SECRET: 32 characters or more, as the settings check. */
  hash_secret: string
  /** SES's settings. Without them no code can be sent, and a request is `security_email_unavailable`. */
  ses: EmailSettings | undefined
  /** The storefront's address, which serves the mark the email opens with. */
  storefront_url: string
}>

/** What a code's verification row keeps between calls: never the code. */
type OtpMetadata = {
  code_hash?: string | null
  attempts?: number
  send_count?: number
  send_window_started_at?: string
}

const TTL_MS = EMAIL_CODE.minutes * 60_000
// A code is EMAIL_CODE.digits digits, its first never 0.
const CODE_FLOOR = 10 ** (EMAIL_CODE.digits - 1)
const CODE_FORM = new RegExp(`^\\d{${EMAIL_CODE.digits}}$`)
const COOLDOWN_MS = EMAIL_CODE.resend_seconds * 1000
const WINDOW_MS = 3_600_000
const SEND_TIMEOUT_MS = 5_000

/** Why a code is refused at confirm: the `details.reason` of `verification_required`. */
export type CodeRefusal = "no_code" | "attempts" | "expired" | "wrong_code"

type ConfirmOutcome =
  | Readonly<{ refused: CodeRefusal }>
  | Readonly<{ confirmed: AuthTypes.ConfirmAuthVerificationResponse }>

const seconds = (ms: number) => Math.max(1, Math.ceil(ms / 1000))

function hashOf(code: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(code).digest("hex")
}

function matches(code: string, expectedHash: string, secret: string): boolean {
  const actual = Buffer.from(hashOf(code, secret), "hex")
  const expected = Buffer.from(expectedHash, "hex")
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected)
}

/** A verification as Medusa may see it: everything but what the provider keeps. */
function sanitized(
  verification: Record<string, any>,
  expiresAt?: Date
): AuthTypes.RequestAuthVerificationResponse {
  return {
    id: verification.id,
    auth_identity_id: verification.auth_identity_id,
    entity_id: verification.entity_id,
    entity_type: verification.entity_type,
    code_provider: verification.code_provider,
    metadata: verification.metadata ?? null,
    verified_at: verification.verified_at ?? null,
    requested_at: verification.requested_at,
    ...(expiresAt ? { expires_at: expiresAt } : {}),
  }
}

// One identity's calls in turn, inside one transaction. Medusa's verification routes run the module
// under a manager, not a transaction, so the provider opens one and takes the advisory lock in it.
async function withIdentityLock<T>(
  identityId: string,
  sharedContext: Context,
  task: (context: Context) => Promise<T>
): Promise<T> {
  const lock = (manager: any) =>
    manager.execute("SELECT pg_advisory_xact_lock(hashtext(?))", [
      `auth-verification:${identityId}`,
    ])
  const transaction = sharedContext.transactionManager as any
  if (transaction?.execute) {
    await lock(transaction)
    return task(sharedContext)
  }
  const manager = sharedContext.manager as any
  if (!manager?.transactional) {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      "The email code needs a database transaction"
    )
  }
  return manager.transactional(async (transactionManager: any) => {
    await lock(transactionManager)
    return task({ ...sharedContext, manager: transactionManager, transactionManager })
  })
}

function withinDeadline<T>(work: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("email send timed out")), SEND_TIMEOUT_MS)
  })
  return Promise.race([work, deadline]).finally(() => clearTimeout(timer))
}

export default class EmailOtpProviderService implements IAuthVerificationProvider {
  static identifier = EMAIL_CODE.provider
  readonly identifier = EmailOtpProviderService.identifier

  private readonly identities: InternalService
  private readonly verifications: InternalService
  private readonly logger: Logger
  private readonly secret: string
  private readonly sender: AccountEmailSender | undefined

  constructor(
    { authIdentityService, authVerificationService, logger }: InjectedDependencies,
    options: EmailOtpOptions
  ) {
    if (!options.hash_secret || options.hash_secret.length < 32) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "OTP_HASH_SECRET must contain at least 32 characters"
      )
    }
    this.identities = authIdentityService
    this.verifications = authVerificationService
    this.logger = logger
    this.secret = options.hash_secret
    this.sender = options.ses
      ? createAccountEmailSender(options.ses, options.storefront_url, logger)
      : undefined
  }

  async request(
    data: AuthTypes.RequestAuthVerificationDTO,
    sharedContext: Context = {}
  ): Promise<AuthTypes.RequestAuthVerificationResponse> {
    const email = normalizeEmail(data.entity_id)
    if (data.entity_type !== EMAIL_CODE.entity_type || !email.includes("@")) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "A valid email is required")
    }
    return withIdentityLock(data.auth_identity_id, sharedContext, async (context) => {
      // The code goes only to the email this identity registered with.
      const [identity] = await this.identities.list(
        {
          id: data.auth_identity_id,
          provider_identities: { provider: "emailpass", entity_id: email },
        },
        { take: 1, skip: 0, relations: ["provider_identities"] },
        context
      )
      if (!identity) {
        throw new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          "The code can go only to the email the account was registered with"
        )
      }
      const [existing] = await this.verifications.list(
        {
          auth_identity_id: data.auth_identity_id,
          entity_id: email,
          entity_type: EMAIL_CODE.entity_type,
          code_provider: this.identifier,
        },
        { take: 1, skip: 0 },
        context
      )
      if (existing?.verified_at) return sanitized(existing)

      const at = Date.now()
      const metadata = (existing?.provider_metadata ?? {}) as OtpMetadata
      const lastSent = existing?.requested_at ? new Date(existing.requested_at).getTime() : 0
      if (lastSent && at - lastSent < COOLDOWN_MS) {
        throw new Refusal("rate_limited", { retry_after: seconds(COOLDOWN_MS - (at - lastSent)) })
      }
      const storedStart = metadata.send_window_started_at
        ? new Date(metadata.send_window_started_at).getTime()
        : 0
      const windowOpen = storedStart > 0 && at - storedStart < WINDOW_MS
      const windowStart = windowOpen ? storedStart : at
      const sendCount = windowOpen ? (metadata.send_count ?? 0) : 0
      if (sendCount >= EMAIL_CODE.sends_per_hour) {
        throw new Refusal("rate_limited", { retry_after: seconds(windowStart + WINDOW_MS - at) })
      }

      const code = crypto.randomInt(CODE_FLOOR, CODE_FLOOR * 10).toString()
      const requestedAt = new Date(at)
      const providerMetadata: OtpMetadata = {
        code_hash: hashOf(code, this.secret),
        attempts: 0,
        send_count: sendCount + 1,
        send_window_started_at: new Date(windowStart).toISOString(),
      }
      const verification = existing
        ? await this.verifications.update(
            {
              id: existing.id,
              provider_metadata: providerMetadata,
              requested_at: requestedAt,
              verified_at: null,
            },
            context
          )
        : await this.verifications.create(
            {
              auth_identity_id: data.auth_identity_id,
              entity_id: email,
              entity_type: EMAIL_CODE.entity_type,
              code_provider: this.identifier,
              provider_metadata: providerMetadata,
              requested_at: requestedAt,
              metadata: data.metadata ?? null,
            },
            context
          )

      try {
        if (!this.sender) throw new Error("no SES settings")
        // The sender names the email by the verification's id in its log line and SES's tags,
        // where a notification's id would be.
        await withinDeadline(
          this.sender.send({
            id: verification.id,
            to: email,
            channel: "email",
            template: "email-code",
            data: { code, minutes: EMAIL_CODE.minutes },
          })
        )
      } catch (error) {
        // Nobody can register while no code goes out, and the shopper is told only to try later.
        this.logger.warn(`email code not sent verification=${verification.id}`)
        captureError(error, { label: "email_not_sent", template: "email-code" })
        throw new Refusal("security_email_unavailable")
      }
      return sanitized(verification, new Date(at + TTL_MS))
    })
  }

  async confirm(
    data: AuthTypes.ConfirmAuthVerificationDTO,
    sharedContext: Context = {}
  ): Promise<AuthTypes.ConfirmAuthVerificationResponse> {
    const identityId = data.auth_identity_id
    if (!identityId) {
      throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Sign in to confirm the code")
    }
    // A wrong code's count is kept, so the refusal is thrown once the transaction that keeps it has
    // committed.
    const outcome = await withIdentityLock<ConfirmOutcome>(
      identityId,
      sharedContext,
      async (context) => {
        const [verification] = await this.verifications.list(
          { auth_identity_id: identityId, code_provider: this.identifier },
          { take: 1, skip: 0 },
          context
        )
        // A confirmed email stays confirmed: asked again, as a retry after the account couldn't
        // be made, it answers the same, so the retry can make it. Nothing new is proven by it.
        if (verification?.verified_at) return { confirmed: verification }
        const metadata = (verification?.provider_metadata ?? {}) as OtpMetadata
        if (!verification || !metadata.code_hash) return { refused: "no_code" }
        const attempts = metadata.attempts ?? 0
        if (attempts >= EMAIL_CODE.attempts) return { refused: "attempts" }
        if (new Date(verification.requested_at).getTime() + TTL_MS <= Date.now()) {
          return { refused: "expired" }
        }
        const submitted = data.code.trim()
        if (!CODE_FORM.test(submitted) || !matches(submitted, metadata.code_hash, this.secret)) {
          await this.verifications.update(
            { id: verification.id, provider_metadata: { ...metadata, attempts: attempts + 1 } },
            context
          )
          return { refused: "wrong_code" }
        }
        return {
          confirmed: await this.verifications.update(
            {
              id: verification.id,
              verified_at: new Date(Date.now()),
              provider_metadata: { ...metadata, code_hash: null },
            },
            context
          ),
        }
      }
    )
    if ("refused" in outcome) {
      throw new Refusal("verification_required", { reason: outcome.refused })
    }
    return outcome.confirmed
  }
}
