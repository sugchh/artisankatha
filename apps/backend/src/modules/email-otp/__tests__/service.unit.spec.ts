import crypto from "node:crypto"

import type { SendEmailCommand } from "@aws-sdk/client-sesv2"
import { EMAIL_CODE } from "@artisankatha/shared"
import type { Context } from "@medusajs/framework/types"

import type { EmailSettings } from "../../../config/env"
import { captureError } from "../../../lib/sentry"
import type { SesClient } from "../../email/ses"
import EmailOtpProviderService from "../service"

// The `email-otp` verification provider (ADR 0130) at the seam Medusa's auth module calls it
// through: its cradle (the auth module's identity and verification services, here an in-memory
// table each), the shared context the module hands it (a manager whose transaction rolls the table
// back on a throw, as Postgres does), the clock, and SES's client, which a stand-in records. The
// old file comes whole, with SES's client where its email transport was and Date.now where its
// clock was (ADR 0127 dropped the transport).

jest.mock("../../../lib/sentry", () => ({ captureError: jest.fn() }))
jest.mock("../../email/ses", () => ({
  ...jest.requireActual("../../email/ses"),
  createSesClient: () => ses.client,
}))

const SECRET = "otp-hash-secret-for-unit-tests-0123456789abcdef"
const EMAIL = "asha@example.com"
const START = new Date("2026-10-17T10:00:00.000Z")

const SES: EmailSettings = {
  region: "ap-south-1",
  senderEmail: "orders@artisankatha.test",
  accessKeyId: "fake-access-key-id-not-for-production",
  secretAccessKey: "fake-secret-access-key-not-for-production",
  apiBaseUrl: undefined,
}

/** One email as SES's client was asked to send it. */
type Sent = Readonly<{ to: string; text: string }>

/** The stand-in for SES's client that the mocked createSesClient hands the provider. */
const ses: { client: SesClient; answer: () => Promise<{ MessageId?: string }> } = {
  answer: async () => ({ MessageId: "message-1" }),
  client: {
    send: async (command: SendEmailCommand) => {
      const input = command.input
      sentNow.push({
        to: input.Destination?.ToAddresses?.[0] ?? "",
        text: input.Content?.Simple?.Body?.Text?.Data ?? "",
      })
      return { ...(await ses.answer()), $metadata: {} }
    },
  },
}

let sentNow: Sent[] = []

type Row = Record<string, any>

function harness(options: { send?: () => Promise<{ MessageId?: string }> } = {}): Readonly<{
  provider: EmailOtpProviderService
  rows: () => Row[]
  sent: Sent[]
  logged: string[]
  context: Context
  at: (seconds: number) => void
}> {
  let rows: Row[] = []
  let ids = 0
  const identities = [
    { id: "authid_asha", provider_identities: [{ provider: "emailpass", entity_id: EMAIL }] },
  ]
  const matches = (row: Row, filter: Row) =>
    Object.entries(filter).every(([key, value]) => row[key] === value)
  const authIdentityService = {
    async list(filter: { id: string; provider_identities?: Row }) {
      return identities.filter(
        (identity) =>
          identity.id === filter.id &&
          (!filter.provider_identities ||
            identity.provider_identities.some((each) => matches(each, filter.provider_identities!)))
      )
    },
  }
  const authVerificationService = {
    async list(filter: Row) {
      return rows.filter((row) => matches(row, filter)).map((row) => ({ ...row }))
    },
    async create(data: Row) {
      const row = { id: `authver_${++ids}`, verified_at: null, metadata: null, ...data }
      rows.push(row)
      return { ...row }
    },
    async update(data: Row) {
      const row = rows.find((each) => each.id === data.id)!
      Object.assign(row, data)
      return { ...row }
    },
  }
  const logged: string[] = []
  const logger = {
    info: (line: string) => logged.push(line),
    warn: (line: string) => logged.push(line),
    error: (line: string) => logged.push(line),
  }
  sentNow = []
  ses.answer = options.send ?? (async () => ({ MessageId: "message-1" }))
  const transactionManager = { execute: async () => [] }
  const context = {
    manager: {
      async transactional(work: (manager: unknown) => Promise<unknown>) {
        const before = structuredClone(rows)
        try {
          return await work(transactionManager)
        } catch (error) {
          rows = before
          throw error
        }
      },
    },
  } as unknown as Context
  let instant = START
  jest.spyOn(Date, "now").mockImplementation(() => instant.getTime())
  const provider = new EmailOtpProviderService(
    { authIdentityService, authVerificationService, logger } as never,
    { hash_secret: SECRET, ses: SES, storefront_url: "https://artisankatha.example" }
  )
  return {
    provider,
    rows: () => rows,
    get sent() {
      return sentNow
    },
    logged,
    context,
    at: (seconds) => {
      instant = new Date(START.getTime() + seconds * 1000)
    },
  }
}

const REQUEST = {
  auth_identity_id: "authid_asha",
  entity_id: EMAIL,
  entity_type: "email",
  code_provider: "email-otp",
}

const confirm = (h: ReturnType<typeof harness>, code: string) =>
  h.provider.confirm(
    { auth_identity_id: "authid_asha", code, code_provider: "email-otp" },
    h.context
  )

/** What a refusal carries for the storefront: its shared code and details. */
const refusal = (details: Record<string, unknown>) =>
  expect.objectContaining({ details: expect.objectContaining(details) })

/** The codes randomInt hands out, in order, so a test knows what was sent. */
function codes(...values: number[]) {
  const spy = jest.spyOn(crypto, "randomInt")
  for (const value of values) spy.mockImplementationOnce(() => value)
  return spy
}

afterEach(() => {
  jest.restoreAllMocks()
})

describe("the email-otp verification provider", () => {
  it("is registered as email-otp and refuses a hash secret under 32 characters", () => {
    expect(EmailOtpProviderService.identifier).toBe("email-otp")
    expect(
      () =>
        new EmailOtpProviderService({} as never, {
          hash_secret: "short",
          ses: SES,
          storefront_url: "https://artisankatha.example",
        })
    ).toThrow("32")
  })

  it("emails a code of EMAIL_CODE's digits from crypto.randomInt and keeps only its HMAC-SHA256 hash", async () => {
    const h = harness()
    const randomInt = codes(482913)

    const verification = await h.provider.request(REQUEST, h.context)

    // Every code of that many digits, its first never 0.
    expect(randomInt).toHaveBeenCalledWith(10 ** (EMAIL_CODE.digits - 1), 10 ** EMAIL_CODE.digits)
    expect(h.sent).toHaveLength(1)
    expect(h.sent[0]).toMatchObject({ to: EMAIL })
    expect(h.sent[0]!.text).toContain("482913")
    const expectedHash = crypto.createHmac("sha256", SECRET).update("482913").digest("hex")
    expect(h.rows()[0]!.provider_metadata.code_hash).toBe(expectedHash)
    // The code leaves only in the email: not in the answer (which Medusa
    // publishes on the event bus), the table or a log line.
    expect(JSON.stringify(verification)).not.toContain("482913")
    expect(JSON.stringify(h.rows())).not.toContain("482913")
    expect(h.logged.join("\n")).not.toContain("482913")
    expect(verification).toMatchObject({ entity_id: EMAIL, verified_at: null })
    expect(verification.expires_at).toEqual(new Date(START.getTime() + 600_000))
  })

  it("confirms the code, clears its hash, and answers a confirmed email the same when asked again", async () => {
    const h = harness()
    codes(482913)
    await h.provider.request(REQUEST, h.context)

    const confirmed = await confirm(h, " 482913 ")

    expect(confirmed.verified_at).toEqual(START)
    expect(h.rows()[0]!.provider_metadata.code_hash).toBeNull()
    // A retry after the account could not be made finds the email confirmed.
    h.at(30)
    expect((await confirm(h, "000000")).verified_at).toEqual(START)
  })

  it("refuses the sent code with a digit short or one over as a wrong one", async () => {
    const h = harness()
    const sent = "482913"
    expect(sent).toHaveLength(EMAIL_CODE.digits)
    codes(Number(sent))
    await h.provider.request(REQUEST, h.context)

    for (const code of [sent.slice(1), `${sent}0`]) {
      await expect(confirm(h, code)).rejects.toEqual(refusal({ reason: "wrong_code" }))
    }
    expect((await confirm(h, sent)).verified_at).toEqual(START)
  })

  it("refuses a confirm with no code sent", async () => {
    const h = harness()

    await expect(confirm(h, "482913")).rejects.toEqual(refusal({ reason: "no_code" }))
  })

  it("keeps a code 600 seconds, and refuses it from then on", async () => {
    const h = harness()
    codes(482913, 271828)
    await h.provider.request(REQUEST, h.context)
    h.at(600)
    await expect(confirm(h, "482913")).rejects.toMatchObject({
      code: "verification_required",
      details: { reason: "expired" },
    })

    await h.provider.request(REQUEST, h.context)
    h.at(1199)
    expect((await confirm(h, "271828")).verified_at).toEqual(new Date(START.getTime() + 1_199_000))
  })

  it("allows 5 attempts at a code, counting the wrong ones, then refuses even the right one", async () => {
    const h = harness()
    codes(482913)
    await h.provider.request(REQUEST, h.context)

    for (let attempt = 1; attempt <= 5; attempt += 1) {
      await expect(confirm(h, "000000")).rejects.toMatchObject({
        code: "verification_required",
        details: { reason: "wrong_code" },
      })
    }
    expect(h.rows()[0]!.provider_metadata.attempts).toBe(5)
    await expect(confirm(h, "482913")).rejects.toEqual(refusal({ reason: "attempts" }))
  })

  it("waits 60 seconds between sends, saying how long is left, and the new code replaces the old", async () => {
    const h = harness()
    codes(482913, 271828)
    await h.provider.request(REQUEST, h.context)

    h.at(59)
    await expect(h.provider.request(REQUEST, h.context)).rejects.toMatchObject({
      code: "rate_limited",
      details: { retry_after: 1 },
    })
    h.at(60)
    await h.provider.request(REQUEST, h.context)

    expect(h.sent).toHaveLength(2)
    await expect(confirm(h, "482913")).rejects.toEqual(refusal({ reason: "wrong_code" }))
    expect((await confirm(h, "271828")).verified_at).not.toBeNull()
  })

  it("sends at most 5 codes an hour", async () => {
    const h = harness()
    for (const minute of [0, 1, 2, 3, 4]) {
      h.at(minute * 60)
      await h.provider.request(REQUEST, h.context)
    }

    h.at(5 * 60)
    await expect(h.provider.request(REQUEST, h.context)).rejects.toMatchObject({
      code: "rate_limited",
      details: { retry_after: 3300 },
    })
    h.at(3600)
    await h.provider.request(REQUEST, h.context)
    expect(h.sent).toHaveLength(6)
  })

  it("rolls the code back and answers security_email_unavailable when the email cannot be sent", async () => {
    const h = harness({
      send: async () => {
        throw new Error("SES refused")
      },
    })

    await expect(h.provider.request(REQUEST, h.context)).rejects.toMatchObject({
      code: "security_email_unavailable",
    })

    expect(h.rows()).toEqual([])
    // Nobody can register while this lasts, so the operator hears of it (ADR 0150).
    expect(captureError).toHaveBeenCalledWith(expect.any(Error), {
      label: "email_not_sent",
      template: "email-code",
    })
  })

  it("gives up on a send after 5 seconds, rolling the code back", async () => {
    jest.useFakeTimers({ doNotFake: ["nextTick", "setImmediate", "queueMicrotask"] })
    try {
      const h = harness({ send: () => new Promise(() => {}) })
      const answer = h.provider.request(REQUEST, h.context)
      const settled = expect(answer).rejects.toMatchObject({ code: "security_email_unavailable" })

      await jest.advanceTimersByTimeAsync(5_000)

      await settled
      expect(h.rows()).toEqual([])
    } finally {
      jest.useRealTimers()
    }
  })

  it("sends nothing for an email the identity was not registered with", async () => {
    const h = harness()

    await expect(
      h.provider.request({ ...REQUEST, entity_id: "eve@example.com" }, h.context)
    ).rejects.toThrow()

    expect(h.sent).toEqual([])
  })

  it("answers a confirmed email with its verification and sends no new code", async () => {
    const h = harness()
    codes(482913)
    await h.provider.request(REQUEST, h.context)
    await confirm(h, "482913")
    h.at(120)

    const again = await h.provider.request(REQUEST, h.context)

    expect(again.verified_at).toEqual(START)
    expect(h.sent).toHaveLength(1)
  })
})

// The store's own case: a backend without SES's settings sends no code, and keeps none.
describe("the email-otp verification provider without SES", () => {
  it("answers security_email_unavailable and keeps no code", async () => {
    const h = harness()
    const provider = new EmailOtpProviderService(
      {
        authIdentityService: { list: async () => [{ id: "authid_asha" }] },
        authVerificationService: { list: async () => [], create: async (row: Row) => row },
        logger: { warn: () => {} },
      } as never,
      { hash_secret: SECRET, ses: undefined, storefront_url: "https://artisankatha.example" }
    )

    await expect(provider.request(REQUEST, h.context)).rejects.toMatchObject({
      code: "security_email_unavailable",
    })
  })
})
