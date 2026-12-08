import { randomInt } from "node:crypto"

import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
  CLIENT_IP_HEADER,
  // @ts-expect-error slice 51: the shared package has no emailed code yet
  EMAIL_CODE,
  PASSWORD_PROBLEMS,
  // @ts-expect-error slice 55: the shared package has no security check yet
  TURNSTILE_TOKEN_HEADER,
  customerMessage,
} from "@artisankatha/shared"

import { config } from "../../src/config/env"
import { setupStore } from "../../src/scripts/setup-store"
import { createOperator } from "../helpers/admin"

jest.setTimeout(300_000)

// Registering with an email and a password (04 TMA.2, D.7; ADR-226): the
// booted backend driven as the storefront's Register and code actions drive
// it. Medusa's native emailpass register runs behind the store's middleware
// (Turnstile, the lowercased email, the shared password rule, the plain
// answer for an email that has an account, and the replacement of an
// unconfirmed identity); the native verification routes send and confirm the
// `email-otp` code, which the suite reads from Mailpit as the shopper reads
// it; then the store's override of POST /store/customers makes the account,
// and the one native refresh names it. A Google sign-in with a password
// account's email joins that account and sends the notice once, and each
// account reads the ways it signs in, which Details shows (TMA.5). Each
// request comes from an address of its own, so the registration rate limit
// (TMA.3) counts no test against another; one test spends an address's code
// emails to hold that the limit counts each address on its own.

type Api = Readonly<{
  get: (path: string, config?: object) => Promise<{ status: number; data: any }>
  post: (
    path: string,
    body?: unknown,
    config?: object
  ) => Promise<{ status: number; data: any; headers: Record<string, unknown> }>
}>

const claimsOf = (token: string) =>
  JSON.parse(Buffer.from(token.split(".")[1]!, "base64url").toString("utf8")) as {
    actor_id: string
  }

const bearer = (token: string) => ({ authorization: `Bearer ${token}` })

const fresh = (name: string) =>
  `${name}-${Date.now()}-${Math.round(Math.random() * 1e6)}@example.com`

const PASSWORD = "quiet-lantern-river"

const freshIp = () => `10.${randomInt(0, 256)}.${randomInt(0, 256)}.${randomInt(1, 255)}`

medusaIntegrationTestRunner({
  moduleName: "account-register",
  testSuite: ({ api, getContainer }: { api: Api; getContainer: () => MedusaContainer }) => {
    describe("registering with an email and a password", () => {
      let container: MedusaContainer
      let headers: Record<string, string>
      // @ts-expect-error slice 54: no account signs in with Google yet
      let google: GoogleFake
      let restoreSiteverify: () => void

      const quietly = { validateStatus: () => true }

      /** Medusa's native register behind the store's middleware: the answer, a token on success. */
      // @ts-expect-error slice 55: no security check yet
      const register = (email: string, password = PASSWORD, token: string | null = PASSING_TOKEN) =>
        api.post(
          "/auth/customer/emailpass/register",
          { email, password },
          {
            headers: {
              [CLIENT_IP_HEADER]: freshIp(),
              ...(token ? { [TURNSTILE_TOKEN_HEADER]: token } : {}),
            },
            ...quietly,
          }
        )

      /** A code email, asked for from the shopper's address as the storefront forwards it. */
      const requestCode = (token: string, email: string, ip = freshIp()) =>
        api.post(
          "/auth/verification/request",
          {
            entity_id: email,
            entity_type: EMAIL_CODE.entity_type,
            code_provider: EMAIL_CODE.provider,
          },
          { headers: { [CLIENT_IP_HEADER]: ip, ...bearer(token) }, ...quietly }
        )

      /** The code of the newest code email to the address, as the shopper reads it. */
      async function codeFor(email: string, sent = 1): Promise<string> {
        // @ts-expect-error slice 51: no code is emailed yet
        await eventually(async () => (await inbox(email)).length >= sent)
        // @ts-expect-error slice 51: no code is emailed yet
        const [newest] = await inbox(email)
        // @ts-expect-error slice 51: no code is emailed yet
        const code = (await messageText(newest!.ID)).match(/\b\d{6}\b/)?.[0]
        if (!code) throw new Error("the code email carried no code")
        return code
      }

      const confirmCode = (token: string, code: string) =>
        api.post(
          "/auth/verification/confirm",
          { code, code_provider: EMAIL_CODE.provider },
          { headers: bearer(token), ...quietly }
        )

      const createAccount = (token: string, body: object = {}) =>
        api.post("/store/customers", body, {
          headers: { ...headers, ...bearer(token) },
          ...quietly,
        })

      /** Registers, confirms the emailed code and makes the account; the token that names it. */
      async function registerAccount(
        email: string,
        names = { first_name: "Asha", last_name: "Sen" }
      ) {
        const { data } = await register(email)
        expect((await requestCode(data.token, email.trim().toLowerCase())).status).toBe(201)
        expect(
          (await confirmCode(data.token, await codeFor(email.trim().toLowerCase()))).status
        ).toBe(200)
        const created = await createAccount(data.token, names)
        expect(created.status).toBe(200)
        const refreshed = await api.post("/auth/token/refresh", {}, { headers: bearer(data.token) })
        expect(claimsOf(refreshed.data.token).actor_id).toBe(created.data.customer.id)
        return {
          token: refreshed.data.token as string,
          customerId: created.data.customer.id as string,
        }
      }

      const me = async (token: string) =>
        (await api.get("/store/customers/me", { headers: { ...headers, ...bearer(token) } })).data
          .customer

      // @ts-expect-error slice 54: no account signs in with Google yet
      async function signInWithGoogle(account: ReturnType<typeof googleAccount>) {
        const started = await api.post("/auth/customer/google", {}, { headers })
        const state = String(new URL(started.data.location).searchParams.get("state"))
        const { data } = await api.post(
          // @ts-expect-error slice 54: no account signs in with Google yet
          `/auth/customer/google/callback?code=${googleCode(account)}&state=${state}`,
          {},
          { headers }
        )
        return data.token as string
      }

      beforeAll(async () => {
        container = getContainer()
        // @ts-expect-error slice 54: no account signs in with Google yet
        google = reachGoogleFake()
        // @ts-expect-error slice 55: no security check yet
        restoreSiteverify = answerSiteverify()
        const { publishableKey } = await setupStore(container)
        headers = { "x-publishable-api-key": String(publishableKey) }
      })

      afterAll(() => {
        restoreSiteverify()
        google.restore()
      })

      it.skip("slice 51: makes a new customer only once the emailed code is confirmed, from the identity's lowercased email, beside a pre-launch guest record", async () => {
        const email = fresh("asha")
        const customers = container.resolve(Modules.CUSTOMER)
        const guest = await customers.createCustomers({
          email,
          first_name: "Before",
          has_account: false,
        })

        const { status, data } = await register(`  ${email.toUpperCase()} `)
        expect(status).toBe(200)
        const [identity] = await container
          .resolve(Modules.AUTH)
          .listProviderIdentities({ provider: "emailpass", entity_id: email })
        expect(identity).toBeDefined()

        // Before the code: no account, and the refusal says the email is not confirmed.
        const early = await createAccount(data.token, { first_name: "Asha" })
        expect(early.status).toBe(403)
        expect(early.data).toMatchObject({ code: "verification_required" })
        expect(await customers.listCustomers({ email, has_account: true })).toEqual([])

        expect((await requestCode(data.token, email)).status).toBe(201)
        const wrong = await confirmCode(data.token, "000000")
        expect(wrong.status).toBe(403)
        expect(wrong.data).toMatchObject({
          code: "verification_required",
          details: { reason: "wrong_code" },
        })
        expect((await confirmCode(data.token, await codeFor(email))).status).toBe(200)

        const created = await createAccount(data.token, {
          email: "someone-else@example.com",
          first_name: "Asha",
          last_name: "Sen",
        })
        expect(created.status).toBe(200)
        const refreshed = await api.post("/auth/token/refresh", {}, { headers: bearer(data.token) })

        expect(await me(refreshed.data.token)).toMatchObject({
          id: created.data.customer.id,
          email,
          first_name: "Asha",
          last_name: "Sen",
          has_account: true,
        })
        expect(created.data.customer.id).not.toBe(guest.id)
        expect(await customers.listCustomers({ email: "someone-else@example.com" })).toEqual([])
        const [unchanged] = await customers.listCustomers({ id: guest.id })
        expect(unchanged).toMatchObject({ email, first_name: "Before", has_account: false })
      })

      it.skip("slice 51: keeps the code in the email alone: in no notification row and no Redis key", async () => {
        const email = fresh("secret")
        const { data } = await register(email)
        expect((await requestCode(data.token, email)).status).toBe(201)
        const code = await codeFor(email)

        const pg = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
        const rows = await pg.raw(
          "select count(*)::int as n from notification where data::text like ?",
          [`%${code}%`]
        )
        expect(rows.rows[0].n).toBe(0)
        // A connection of the suite's own: the app's shared client stays open.
        if (config.phase !== "run") throw new Error("the suite needs a run's REDIS_URL")
        // @ts-expect-error slice 51: the suite reads Redis with ioredis once a code is emailed
        const redis = new Redis(config.redisUrl)
        try {
          const keys = await redis.keys("*")
          // @ts-expect-error slice 51: the suite reads Redis with ioredis once a code is emailed
          expect(keys.some((key) => key.includes(code))).toBe(false)
          for (const key of keys) {
            const type = await redis.type(key)
            const value =
              type === "string"
                ? await redis.get(key)
                : type === "hash"
                  ? JSON.stringify(await redis.hgetall(key))
                  : type === "list"
                    ? JSON.stringify(await redis.lrange(key, 0, -1))
                    : ""
            expect(value ?? "").not.toContain(code)
          }
        } finally {
          await redis.quit()
        }
      })

      it.skip("slice 51: replaces an unconfirmed identity of the same email, so nobody holds someone else's email", async () => {
        const email = fresh("squatted")
        const auth = container.resolve(Modules.AUTH)
        expect((await register(email, "someone-elses-guess")).status).toBe(200)
        const [squatter] = await auth.listProviderIdentities({
          provider: "emailpass",
          entity_id: email,
        })

        const { status, data } = await register(email)

        expect(status).toBe(200)
        const identities = await auth.listProviderIdentities({
          provider: "emailpass",
          entity_id: email,
        })
        expect(identities).toHaveLength(1)
        expect(identities[0]!.auth_identity_id).not.toBe(squatter!.auth_identity_id)
        expect((await requestCode(data.token, email)).status).toBe(201)
      })

      it.skip("slice 51: never replaces an identity that has a confirmed code, answering account_exists", async () => {
        const email = fresh("confirmed")
        const { data } = await register(email)
        await requestCode(data.token, email)
        expect((await confirmCode(data.token, await codeFor(email))).status).toBe(200)
        // A retry after the account could not be made finds the email confirmed.
        expect((await confirmCode(data.token, "000000")).status).toBe(200)

        const again = await register(email, "another-quiet-lantern")

        expect(again.status).toBe(409)
        expect(again.data).toMatchObject({
          code: "account_exists",
          details: { sign_in: "password" },
        })
        const identities = await container
          .resolve(Modules.AUTH)
          .listProviderIdentities({ provider: "emailpass", entity_id: email })
        expect(identities).toHaveLength(1)
      })

      it.skip("slice 54: answers an email with a password account plainly, and one with a Google account that it signs in with Google", async () => {
        const email = fresh("member")
        await registerAccount(email)

        const password = await register(email.toUpperCase())
        expect(password.status).toBe(409)
        expect(password.data).toMatchObject({
          code: "account_exists",
          message: "There's already an account with this email. Sign in, or set a new password.",
          details: { sign_in: "password" },
        })

        // @ts-expect-error slice 54: no account signs in with Google yet
        const account = googleAccount()
        const token = await signInWithGoogle(account)
        expect((await createAccount(token)).status).toBe(200)

        const googleOnly = await register(account.email)
        expect(googleOnly.status).toBe(409)
        expect(googleOnly.data).toMatchObject({
          code: "account_exists",
          message: "This email signs in with Google.",
          details: { sign_in: "google" },
        })
      })

      it.skip("slice 55: checks the shared password rule and Turnstile on the server", async () => {
        const email = fresh("rules")

        const common = await register(email, "password1")
        expect(common.status).toBe(400)
        const short = await register(email, "m7kq2wz")
        expect(short.status).toBe(400)
        const local = await register(email, `my-${email.split("@")[0]}-pass`)
        expect(local.status).toBe(400)
        // @ts-expect-error slice 55: no security check yet
        const refused = await register(email, PASSWORD, REFUSED_TOKEN)
        expect(refused.status).toBe(403)
        expect(refused.data).toMatchObject({ code: "turnstile_failed" })
        const missing = await register(email, PASSWORD, null)
        expect(missing.status).toBe(403)

        const identities = await container
          .resolve(Modules.AUTH)
          .listProviderIdentities({ provider: "emailpass", entity_id: email })
        expect(identities).toEqual([])
      })

      it.skip("slice 51: counts code emails by the shopper's address: one address's eleventh in the hour is refused, and the same registrant from its own address gets its code", async () => {
        const shared = freshIp()
        const registrants: { email: string; token: string }[] = []
        for (let n = 1; n <= 11; n += 1) {
          const email = fresh(`shared-${n}`)
          const { status, data } = await register(email)
          expect(status).toBe(200)
          registrants.push({ email, token: data.token })
        }
        const eleventh = registrants.pop()!

        for (const { email, token } of registrants) {
          expect((await requestCode(token, email, shared)).status).toBe(201)
        }
        const refused = await requestCode(eleventh.token, eleventh.email, shared)
        expect(refused.status).toBe(429)
        expect(refused.data).toMatchObject({ code: "rate_limited" })

        expect((await requestCode(eleventh.token, eleventh.email, freshIp())).status).toBe(201)
        expect(await codeFor(eleventh.email)).toMatch(/^\d{6}$/)
      })

      it.skip("slice 54: joins a Google sign-in with a password account's email to that account, and sends the notice once", async () => {
        const email = fresh("linked")
        const { customerId } = await registerAccount(email)
        // @ts-expect-error slice 54: no account signs in with Google yet
        const account = googleAccount({ email })

        const first = await signInWithGoogle(account)
        expect(claimsOf(first).actor_id).toBe("")
        const joined = await createAccount(first)
        expect(joined.status).toBe(200)
        expect(joined.data.customer.id).toBe(customerId)
        const refreshed = await api.post("/auth/token/refresh", {}, { headers: bearer(first) })
        expect(claimsOf(refreshed.data.token).actor_id).toBe(customerId)

        // A second sign-in names the account at once, and sends no second notice.
        expect(claimsOf(await signInWithGoogle(account)).actor_id).toBe(customerId)
        const notices = async () =>
          // @ts-expect-error slice 51: no code is emailed yet
          (await inbox(email)).filter(
            // @ts-expect-error slice 51: no code is emailed yet
            ({ Subject }) => Subject === "You can now sign in with Google"
          )
        // @ts-expect-error slice 51: no code is emailed yet
        await eventually(async () => (await notices()).length === 1)
        expect(await container.resolve(Modules.CUSTOMER).listCustomers({ email })).toHaveLength(1)
      })

      it.skip("slice 54: tells each account the ways it signs in, from the identities that name it alone", async () => {
        const methodsOf = async (token: string | null) =>
          api.get("/store/customers/me/sign-in-methods", {
            headers: { ...headers, ...(token ? bearer(token) : {}) },
            ...quietly,
          })

        const passwordOnly = await registerAccount(fresh("methods"))
        expect((await methodsOf(passwordOnly.token)).data).toEqual({
          sign_in_methods: { google: false, password: true },
        })

        // @ts-expect-error slice 54: no account signs in with Google yet
        const googleFirst = await signInWithGoogle(googleAccount())
        expect((await createAccount(googleFirst)).status).toBe(200)
        const googleOnly = await api.post(
          "/auth/token/refresh",
          {},
          { headers: bearer(googleFirst) }
        )
        expect((await methodsOf(googleOnly.data.token)).data).toEqual({
          sign_in_methods: { google: true, password: false },
        })

        // A password session reads the Google identity that joined its account.
        const email = fresh("joined-methods")
        const both = await registerAccount(email)
        // @ts-expect-error slice 54: no account signs in with Google yet
        const joining = await signInWithGoogle(googleAccount({ email }))
        expect((await createAccount(joining)).status).toBe(200)
        expect((await methodsOf(both.token)).data).toEqual({
          sign_in_methods: { google: true, password: true },
        })

        expect((await methodsOf(null)).status).toBe(401)
      })
    })

    // The store's own cases (ADR 0089, ADR 0091): the check before Medusa registers, from the
    // shared rules, and its limit on tries, while the emailed code, Google and the security check
    // wait for their slices.
    describe("the store's check before Medusa registers", () => {
      let container: MedusaContainer
      let headers: Record<string, string>

      const quietly = { validateStatus: () => true }

      /** The headers of a request from one address, as the storefront forwards it. */
      const from = (ip = freshIp()) => ({ headers: { [CLIENT_IP_HEADER]: ip }, ...quietly })

      /** Medusa's own register, as a caller that skips the storefront sends it. */
      const register = (email: string, password = PASSWORD, ip = freshIp()) =>
        api.post("/auth/customer/emailpass/register", { email, password }, from(ip))

      /** The emailpass sign-in an email has, if any. */
      const loginOf = async (email: string) => {
        const [login] = await container
          .resolve(Modules.AUTH)
          .listProviderIdentities({ provider: "emailpass", entity_id: email })
        return login
      }

      beforeAll(async () => {
        container = getContainer()
        const { publishableKey } = await setupStore(container)
        headers = { "x-publishable-api-key": publishableKey }
      })

      it("registers the email trimmed and in lower case, so one address is one sign-in", async () => {
        const email = fresh("lowered")

        expect((await register(`  ${email.toUpperCase()} `)).status).toBe(200)

        expect(await loginOf(email)).toBeDefined()
      })

      it("refuses a body without a real email, and a password the shared rule refuses, in the rule's words", async () => {
        const email = fresh("refused")

        expect((await register("asha")).status).toBe(400)
        const common = await register(email, "password1")
        expect(common.status).toBe(400)
        expect(common.data.message).toBe(PASSWORD_PROBLEMS.common)
        expect(await loginOf(email)).toBeUndefined()
      })

      it("checks every path that reaches Medusa's register route, and refuses a kind of account it doesn't know", async () => {
        const email = fresh("paths")

        for (const path of [
          "/auth/user/emailpass/register",
          "/auth/%63ustomer/emailpas%73/register",
        ]) {
          const { status, data } = await api.post(path, { email, password: "password1" }, from())
          expect(status).toBe(400)
          expect(data.message).toBe(PASSWORD_PROBLEMS.common)
        }
        const seller = await api.post(
          "/auth/seller/emailpass/register",
          { email, password: PASSWORD },
          from()
        )
        expect(seller.status).toBe(400)
        expect(await loginOf(email)).toBeUndefined()
      })

      it("answers account_exists in the shared words for a shopper's email and an Admin user's alike, and deletes neither sign-in", async () => {
        const shopper = fresh("member")
        const { data } = await register(shopper)
        const made = await api.post(
          "/store/customers",
          { email: shopper, first_name: "Asha", last_name: "Sen" },
          { headers: { ...headers, ...bearer(data.token) }, ...quietly }
        )
        expect(made.status).toBe(200)
        const operator = { email: fresh("operator"), password: "operator-quiet-lantern" }
        await createOperator(container, operator)

        for (const email of [shopper, operator.email]) {
          const again = await register(email.toUpperCase(), "another-quiet-lantern")
          expect(again.status).toBe(409)
          expect(again.data).toMatchObject({
            code: "account_exists",
            message: customerMessage("account_exists"),
          })
        }

        expect(await loginOf(shopper)).toBeDefined()
        const signedIn = await api.post("/auth/user/emailpass", operator, quietly)
        expect(signedIn.status).toBe(200)
      })

      it("lets Medusa finish a registration left half-made with the same password, and answers its own 401 to another", async () => {
        const email = fresh("halfway")
        expect((await register(email)).status).toBe(200)

        expect((await register(email)).status).toBe(200)
        const other = await register(email, "another-quiet-lantern")
        expect(other.status).toBe(401)
        expect(other.data.message).toBe("Identity with email already exists")
      })

      /** The answer to a try that the limit refuses: 429, the shared code and words, and when to try again. */
      const expectRateLimited = (answer: {
        status: number
        data: unknown
        headers: Record<string, unknown>
      }) => {
        expect(answer.status).toBe(429)
        expect(answer.data).toEqual({
          type: "not_allowed",
          code: "rate_limited",
          message: customerMessage("rate_limited"),
        })
        const seconds = Number(answer.headers["retry-after"])
        expect(seconds).toBeGreaterThan(0)
        expect(seconds).toBeLessThanOrEqual(3600)
      }

      it("counts every try from one address, refused ones too, and refuses its eleventh in the hour while other addresses register", async () => {
        const shared = freshIp()
        for (let attempt = 1; attempt <= 10; attempt += 1) {
          expect((await register(fresh("crowd"), "password1", shared)).status).toBe(400)
        }

        const email = fresh("eleventh")
        expectRateLimited(await register(email, PASSWORD, shared))
        expect(await loginOf(email)).toBeUndefined()
        expect((await register(email)).status).toBe(200)
      })

      it("counts every try for one email from any address, and refuses its eleventh in the hour while other emails register", async () => {
        const email = fresh("target")
        for (let attempt = 1; attempt <= 10; attempt += 1) {
          expect((await register(email, "password1")).status).toBe(400)
        }

        expectRateLimited(await register(email.toUpperCase()))
        expect(await loginOf(email)).toBeUndefined()
        expect((await register(fresh("neighbour"))).status).toBe(200)
      })

      it("hashes a new password with scrypt at logN 15, r 8 and p 3", async () => {
        const email = fresh("hashed")
        expect((await register(email)).status).toBe(200)

        const login = await loginOf(email)
        expect(login).toBeDefined()
        // scrypt-kdf's key: "scrypt", a version byte, logN, then r and p as big-endian uint32.
        const hash = Buffer.from(String(login!.provider_metadata!.password), "base64")
        expect(hash.subarray(0, 6).toString()).toBe("scrypt")
        expect({
          logN: hash.readUInt8(7),
          r: hash.readUInt32BE(8),
          p: hash.readUInt32BE(12),
        }).toEqual({ logN: 15, r: 8, p: 3 })
      })
    })
  },
})
