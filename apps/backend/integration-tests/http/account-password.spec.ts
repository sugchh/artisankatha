import { randomInt } from "node:crypto"

import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules, generateJwtToken } from "@medusajs/framework/utils"
import { createCustomerAccountWorkflow } from "@medusajs/medusa/core-flows"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
  CLIENT_IP_HEADER,
  CUSTOMER_SESSION_DAYS,
  EMAIL_CODE,
  TURNSTILE_TOKEN_HEADER,
  customerMessage,
} from "@artisankatha/shared"

import { setupStore } from "../../src/scripts/setup-store"
import { createOperator } from "../helpers/admin"
import {
  googleAccount,
  googleCode,
  reachGoogleFake,
  signInWithGoogle,
  type GoogleFake,
} from "../helpers/google"
import {
  codeIn,
  eventually,
  inbox,
  passwordEmailsTo,
  resetTokenIn,
  resetTokensIn,
} from "../helpers/ses"
import { PASSING_TOKEN, REFUSED_TOKEN, answerSiteverify } from "../helpers/turnstile"
import { accountHolder } from "../helpers/shopper"

jest.setTimeout(300_000)

// Signing in with a password, and resetting a forgotten one (04 TMA.3, D.7;
// ADR-226): the booted backend driven as the storefront's Sign in, Forgot
// and Reset actions drive it. Sign in answers one neutral
// `invalid_credentials` for a wrong password and an unknown email, and the
// sign-in rate limits count failures per address and per email, a success
// clearing the email's; the registration, code and reset requests share one
// row per address and per email, so registering an email again does not
// buy its code emails a new hour; a code takes five tries. Forgot answers
// 201 whatever the email and emails the link only to a password account;
// saving the new password through the link's token refuses every token
// issued before it on the customer, order and cart routes, and the account's
// update refuses a body carrying metadata, so no token can write the cut-off
// back, while the name and phone still save (#393). Each request
// comes from an address of its own unless a test counts one address, so no
// test spends another's budget.
//
// The old file comes whole (ADR 0093). Since lesson 118 its cases of the
// emailed code and the password link run (ADR 0130, ADR 0131), reading the code
// and the link from the fake SES where they read Mailpit, and since lesson 120
// the case of Forgot's one answer with the security check (ADR 0135). The store's
// own case below adds a registration nobody finished and the Admin's email. The cut-off
// is the time emailpass saved the password, so the case of an account update
// carrying metadata keeps the sign-out rather than refusing the update. A limit's
// seconds come in Retry-After (ADR 0091).

type Api = Readonly<{
  get: (path: string, config?: object) => Promise<{ status: number; data: any }>
  head: (path: string, config?: object) => Promise<{ status: number }>
  post: (
    path: string,
    body?: unknown,
    config?: object
  ) => Promise<{ status: number; data: any; headers: Record<string, unknown> }>
}>

const claimsOf = (token: string) =>
  JSON.parse(Buffer.from(token.split(".")[1]!, "base64url").toString("utf8")) as {
    actor_id: string
    iat: number
    exp: number
  }

const bearer = (token: string) => ({ authorization: `Bearer ${token}` })

const fresh = (name: string) =>
  `${name}-${Date.now()}-${Math.round(Math.random() * 1e6)}@example.com`

const freshIp = () => `10.${randomInt(0, 256)}.${randomInt(0, 256)}.${randomInt(1, 255)}`

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const PASSWORD = "quiet-lantern-river"
const SIGN_IN = "/auth/customer/emailpass"
const NEW_PASSWORD = "brass-kettle-monsoon"

medusaIntegrationTestRunner({
  moduleName: "account-password",
  testSuite: ({ api, getContainer }: { api: Api; getContainer: () => MedusaContainer }) => {
    describe("signing in with a password, and resetting a forgotten one", () => {
      let container: MedusaContainer
      let headers: Record<string, string>
      let google: GoogleFake
      let restoreSiteverify: () => void

      const quietly = { validateStatus: () => true }
      const from = (ip: string, extra: Record<string, string> = {}) => ({
        headers: { [CLIENT_IP_HEADER]: ip, ...extra },
        ...quietly,
      })

      const signIn = (email: string, password: string, ip = freshIp()) =>
        api.post("/auth/customer/emailpass", { email, password }, from(ip))

      const register = (email: string, ip = freshIp()) =>
        api.post(
          "/auth/customer/emailpass/register",
          { email, password: PASSWORD },
          from(ip, { [TURNSTILE_TOKEN_HEADER]: PASSING_TOKEN })
        )

      const requestCode = (token: string, email: string, ip = freshIp()) =>
        api.post(
          "/auth/verification/request",
          {
            entity_id: email,
            entity_type: EMAIL_CODE.entity_type,
            code_provider: EMAIL_CODE.provider,
          },
          from(ip, bearer(token))
        )

      const confirmCode = (token: string, code: string) =>
        api.post(
          "/auth/verification/confirm",
          { code, code_provider: EMAIL_CODE.provider },
          from(freshIp(), bearer(token))
        )

      const requestReset = (email: string, ip = freshIp(), turnstile = PASSING_TOKEN) =>
        api.post(
          "/auth/customer/emailpass/reset-password",
          { identifier: email },
          from(ip, { [TURNSTILE_TOKEN_HEADER]: turnstile })
        )

      const saveNewPassword = (resetToken: string, password: string, ip = freshIp()) =>
        api.post("/auth/customer/emailpass/update", { password }, from(ip, bearer(resetToken)))

      /** The 6-digit code of the newest code email to the address: from the fake SES. */
      const codeFor = (email: string) => codeIn(email)

      /** The token in the newest password email's link, once one has arrived. */
      const resetTokenFor = (email: string) => resetTokenIn(email)

      /** Registers and confirms the code; the registration's token, which names no customer yet. */
      async function confirmedIdentity(email: string): Promise<string> {
        const { data } = await register(email)
        expect((await requestCode(data.token, email)).status).toBe(201)
        expect((await confirmCode(data.token, await codeFor(email))).status).toBe(200)
        return data.token
      }

      /** Makes the account for a token that names no customer, as the storefront does; the token that names it. */
      async function makeAccount(token: string): Promise<{ token: string; customerId: string }> {
        const created = await api.post(
          "/store/customers",
          { first_name: "Asha", last_name: "Sen" },
          { headers: { ...headers, ...bearer(token) } }
        )
        const refreshed = await api.post("/auth/token/refresh", {}, { headers: bearer(token) })
        return { token: refreshed.data.token, customerId: created.data.customer.id }
      }

      const passwordAccount = async (email: string) => makeAccount(await confirmedIdentity(email))

      /** When the email's password was last saved, as emailpass keeps it on its own row (ADR 0131). */
      async function savedAt(email: string): Promise<string | undefined> {
        const [login] = await container
          .resolve(Modules.AUTH)
          .listProviderIdentities(
            { provider: "emailpass", entity_id: email },
            { select: ["provider_metadata"] }
          )
        return login?.provider_metadata?.password_updated_at as string | undefined
      }

      const asCustomer = (token: string) => ({
        headers: { ...headers, ...bearer(token) },
        ...quietly,
      })

      beforeAll(async () => {
        container = getContainer()
        google = reachGoogleFake()
        restoreSiteverify = answerSiteverify()
        const { publishableKey } = await setupStore(container)
        headers = { "x-publishable-api-key": String(publishableKey) }
      })

      afterAll(() => {
        restoreSiteverify()
        google.restore()
      })

      it("answers a wrong password and an unknown email the same, and signs the account in with its password", async () => {
        const email = fresh("member")
        const { customerId } = await passwordAccount(email)

        const wrong = await signIn(email, "not-the-password")
        const unknown = await signIn(fresh("nobody"), PASSWORD)

        expect(wrong.status).toBe(401)
        expect(wrong.data).toEqual({
          type: "not_allowed",
          code: "invalid_credentials",
          message: "That email and password don't match. Try again, or set a new password.",
        })
        expect(unknown.status).toBe(401)
        expect(unknown.data).toEqual(wrong.data)

        const right = await signIn(` ${email.toUpperCase()}`, PASSWORD)
        expect(right.status).toBe(200)
        expect(claimsOf(right.data.token).actor_id).toBe(customerId)
      })

      it("signs in an identity whose code was confirmed but which has no account yet, with a token the account is made for", async () => {
        const email = fresh("unfinished")
        await confirmedIdentity(email)

        const { status, data } = await signIn(email, PASSWORD)

        expect(status).toBe(200)
        expect(claimsOf(data.token).actor_id).toBe("")
        const { token, customerId } = await makeAccount(data.token)
        expect(claimsOf(token).actor_id).toBe(customerId)
        const me = await api.get("/store/customers/me", asCustomer(token))
        expect(me.data.customer).toMatchObject({ id: customerId, email, has_account: true })
      })

      it("refuses the sixth failure in 15 minutes for one email, and a success clears the email's count", async () => {
        const email = fresh("guessed")
        await passwordAccount(email)

        for (let failure = 1; failure <= 4; failure += 1) {
          expect((await signIn(email, `guess-${failure}`)).status).toBe(401)
        }
        expect((await signIn(email, PASSWORD)).status).toBe(200)
        for (let failure = 1; failure <= 5; failure += 1) {
          expect((await signIn(email, `guess-again-${failure}`)).status).toBe(401)
        }

        const blocked = await signIn(email, PASSWORD)
        expect(blocked.status).toBe(429)
        expect(blocked.data).toMatchObject({ code: "rate_limited" })
        // ADR 0091: the seconds to wait come in Retry-After, as HTTP says them.
        expect(Number(blocked.headers["retry-after"])).toBeGreaterThan(14 * 60)
      })

      it("refuses the sixth failure in 15 minutes from one address, and never counts its successes", async () => {
        const ip = freshIp()
        const email = fresh("neighbour")
        await passwordAccount(email)

        for (let success = 1; success <= 6; success += 1) {
          expect((await signIn(email, PASSWORD, ip)).status).toBe(200)
        }
        for (let failure = 1; failure <= 5; failure += 1) {
          expect((await signIn(fresh("sprayed"), PASSWORD, ip)).status).toBe(401)
        }

        const blocked = await signIn(email, PASSWORD, ip)
        expect(blocked.status).toBe(429)
        expect(blocked.data).toMatchObject({ code: "rate_limited" })
        expect((await signIn(email, PASSWORD)).status).toBe(200)
      })

      it("refuses the eleventh registration, code or reset request in an hour for one email, however often it registers again", async () => {
        const email = fresh("requested")

        for (let round = 1; round <= 5; round += 1) {
          const { status, data } = await register(email)
          expect(status).toBe(200)
          expect((await requestCode(data.token, email)).status).toBe(201)
          // The provider's own minute between sends does not hold across a new registration.
        }

        const { data: last } = await register(fresh("other"))
        const registration = await register(email)
        expect(registration.status).toBe(429)
        expect(registration.data).toMatchObject({ code: "rate_limited" })
        expect((await requestReset(email)).status).toBe(429)
        expect((await requestCode(last.token, email)).status).toBe(429)
      })

      it("refuses the eleventh registration, code or reset request in an hour from one address", async () => {
        const ip = freshIp()
        const email = fresh("household")
        const { data } = await register(email, ip)
        expect((await requestCode(data.token, email, ip)).status).toBe(201)
        for (let reset = 1; reset <= 8; reset += 1) {
          expect((await requestReset(fresh("forgot"), ip)).status).toBe(201)
        }

        const reset = await requestReset(fresh("forgot"), ip)
        expect(reset.status).toBe(429)
        expect(reset.data).toMatchObject({ code: "rate_limited" })
        expect((await register(fresh("household"), ip)).status).toBe(429)
        expect((await requestCode(data.token, email, ip)).status).toBe(429)
      })

      it("takes five tries at a code, then refuses even the right one", async () => {
        const email = fresh("tries")
        const { data } = await register(email)
        expect((await requestCode(data.token, email)).status).toBe(201)
        const code = await codeFor(email)

        for (let attempt = 1; attempt <= EMAIL_CODE.attempts; attempt += 1) {
          const wrong = await confirmCode(data.token, code === "000000" ? "111111" : "000000")
          expect(wrong.status).toBe(403)
        }

        const right = await confirmCode(data.token, code)
        expect(right.status).toBe(403)
        expect(right.data).toMatchObject({
          code: "verification_required",
          details: { reason: "attempts" },
        })
      })

      it("answers 201 to every reset request and emails the link only to a password account", async () => {
        const member = fresh("forgetful")
        await passwordAccount(member)
        const nobody = fresh("nobody")
        const googleOnly = googleAccount()
        const started = await api.post("/auth/customer/google", {}, { headers })
        const state = String(new URL(started.data.location).searchParams.get("state"))
        const signedIn = await api.post(
          `/auth/customer/google/callback?code=${googleCode(googleOnly)}&state=${state}`,
          {},
          { headers }
        )
        await makeAccount(signedIn.data.token)

        const refused = await requestReset(member, freshIp(), REFUSED_TOKEN)
        expect(refused.status).toBe(403)
        expect(refused.data).toMatchObject({ code: "turnstile_failed" })
        for (const email of [nobody, googleOnly.email, member.toUpperCase()]) {
          const answer = await requestReset(email)
          expect(answer.status).toBe(201)
        }

        const token = await resetTokenFor(member)
        expect(token.split(".")).toHaveLength(3)
        // The member's email arrived, so the other two had their turn and sent nothing.
        await sleep(1_000)
        expect(await inbox(nobody)).toEqual([])
        expect(await inbox(googleOnly.email)).toEqual([])
      })

      it("saves a new password through the link, once, and refuses every token issued before it", async () => {
        const email = fresh("reset")
        const { token: old } = await passwordAccount(email)
        const [region] = await container.resolve(Modules.REGION).listRegions({}, { take: 1 })
        const { cart } = (
          await api.post("/store/carts", { region_id: region!.id }, { headers: { ...headers } })
        ).data
        // Whole seconds: the cut-off is a second after the old token was issued.
        await sleep(1_100)
        expect((await requestReset(email)).status).toBe(201)
        const resetToken = await resetTokenFor(email)

        const weak = await saveNewPassword(resetToken, "password1")
        expect(weak.status).toBe(400)
        expect((await api.get("/store/customers/me", asCustomer(old))).status).toBe(200)

        const saved = await saveNewPassword(resetToken, NEW_PASSWORD)
        expect(saved.status).toBe(200)
        expect((await saveNewPassword(resetToken, `${NEW_PASSWORD}-again`)).status).toBe(401)

        // ADR 0131: the cut-off is the time emailpass saved the password, on the sign-in's own row.
        const cutOff = await savedAt(email)
        expect(Date.parse(cutOff!) / 1000).toBeGreaterThan(claimsOf(old).iat)

        expect((await api.get("/store/customers/me", asCustomer(old))).status).toBe(401)
        expect((await api.get("/store/orders", asCustomer(old))).status).toBe(401)
        expect((await api.get("/store/customers/me/sign-in-methods", asCustomer(old))).status).toBe(
          401
        )
        expect((await api.get(`/store/carts/${cart.id}`, asCustomer(old))).status).toBe(401)
        expect((await api.get(`/store/carts/${cart.id}`, { headers, ...quietly })).status).toBe(200)

        expect((await signIn(email, PASSWORD)).status).toBe(401)
        const signedIn = await signIn(email, NEW_PASSWORD)
        expect(signedIn.status).toBe(200)
        expect((await api.get("/store/customers/me", asCustomer(signedIn.data.token))).status).toBe(
          200
        )

        // The spent link, opened again a second later, changes nothing and signs nobody out.
        await sleep(1_100)
        expect((await saveNewPassword(resetToken, `${NEW_PASSWORD}-later`)).status).toBe(401)
        expect((await api.get("/store/customers/me", asCustomer(signedIn.data.token))).status).toBe(
          200
        )
        expect(await savedAt(email)).toBe(cutOff)
      })

      // ADR 0131: the old store kept the cut-off in the account's metadata, so it refused an update
      // that carried any. Here the cut-off is the sign-in's own, which no Store route writes.
      it("keeps a reset's sign-out whatever the account's update carries, and saves the name and phone", async () => {
        const email = fresh("details")
        const { token: old, customerId } = await passwordAccount(email)
        // Whole seconds: the cut-off is a second after the old token was issued.
        await sleep(1_100)
        expect((await requestReset(email)).status).toBe(201)
        expect((await saveNewPassword(await resetTokenFor(email), NEW_PASSWORD)).status).toBe(200)
        const { token } = (await signIn(email, NEW_PASSWORD)).data
        const cutOff = await savedAt(email)
        expect(cutOff).toBeDefined()

        const saved = await api.post(
          "/store/customers/me",
          {
            first_name: "Asha",
            last_name: "Roy",
            phone: "+919876543210",
            metadata: { v: 1, sessions_valid_after: "2020-01-01T00:00:00.000Z" },
          },
          asCustomer(token)
        )
        expect(saved.status).toBe(200)
        expect(saved.data.customer).toMatchObject({
          first_name: "Asha",
          last_name: "Roy",
          phone: "+919876543210",
        })
        expect(await savedAt(email)).toBe(cutOff)
        expect((await api.get("/store/customers/me", asCustomer(old))).status).toBe(401)
        const updated = await container.resolve(Modules.CUSTOMER).retrieveCustomer(customerId)
        expect(updated).toMatchObject({ first_name: "Asha", last_name: "Roy" })
      })

      it("lets a shopper locked out by wrong passwords sign in once the new password is saved", async () => {
        const ip = freshIp()
        const email = fresh("locked")
        await passwordAccount(email)
        for (let failure = 1; failure <= 5; failure += 1) {
          expect((await signIn(email, `guess-${failure}`, ip)).status).toBe(401)
        }
        expect((await signIn(email, PASSWORD, ip)).status).toBe(429)

        expect((await requestReset(email, ip)).status).toBe(201)
        const saved = await saveNewPassword(await resetTokenFor(email), NEW_PASSWORD, ip)
        expect(saved.status).toBe(200)

        expect((await signIn(email, NEW_PASSWORD, ip)).status).toBe(200)
      })
    })

    // The store's own cases (ADR 0093, ADR 0130): what Sign in answers beyond the old cases above,
    // with accounts made through the emailed code.
    describe("the store's sign-in", () => {
      let container: MedusaContainer
      let headers: Record<string, string>
      let google: GoogleFake

      const quietly = { validateStatus: () => true }

      /** The headers of a request from one address, as the storefront forwards it. */
      // Each request carries the security check's passing token, which the fake Cloudflare vouches
      // for (ADR 0135).
      const from = (ip = freshIp()) => ({
        headers: { [CLIENT_IP_HEADER]: ip, [TURNSTILE_TOKEN_HEADER]: PASSING_TOKEN },
        ...quietly,
      })

      const signIn = (email: string, password: string, ip = freshIp(), path = SIGN_IN) =>
        api.post(path, { email, password }, from(ip))

      /** A shopper's account, made as Register makes it: the sign-in, the code, then the customer. */
      async function shopper(email: string): Promise<void> {
        await accountHolder(api, headers, email)
      }

      /** The answer to a sign-in the limit refuses: 429, the shared code, and at most 15 minutes. */
      const expectRateLimited = (answer: {
        status: number
        data: unknown
        headers: Record<string, unknown>
      }) => {
        expect(answer.status).toBe(429)
        expect(answer.data).toMatchObject({ code: "rate_limited" })
        const seconds = Number(answer.headers["retry-after"])
        expect(seconds).toBeGreaterThan(14 * 60)
        expect(seconds).toBeLessThanOrEqual(15 * 60)
      }

      beforeAll(async () => {
        container = getContainer()
        google = reachGoogleFake()
        const { publishableKey } = await setupStore(container)
        headers = { "x-publishable-api-key": publishableKey }
      })

      afterAll(() => google.restore())

      it("gives a shopper's token 30 days, from Sign in and from Register's last call alike", async () => {
        const days = (token: string) => {
          const { iat, exp } = claimsOf(token)
          return (exp - iat) / (24 * 60 * 60)
        }
        const email = fresh("month")
        const { data: registration } = await api.post(
          "/auth/customer/emailpass/register",
          { email, password: PASSWORD },
          from()
        )
        const registering = { headers: bearer(registration.token) }
        await api.post(
          "/auth/verification/request",
          {
            entity_id: email,
            entity_type: EMAIL_CODE.entity_type,
            code_provider: EMAIL_CODE.provider,
          },
          registering
        )
        await api.post(
          "/auth/verification/confirm",
          { code: await codeIn(email), code_provider: EMAIL_CODE.provider },
          registering
        )
        await api.post(
          "/store/customers",
          { first_name: "Asha", last_name: "Sen" },
          { headers: { ...headers, ...bearer(registration.token) } }
        )
        // Register's last call, as the storefront makes it: the token swapped for one that names
        // the account it just made.
        const registered = await api.post(
          "/auth/token/refresh",
          {},
          { headers: bearer(registration.token) }
        )
        const signedIn = await signIn(email, PASSWORD)

        expect(days(registered.data.token)).toBe(CUSTOMER_SESSION_DAYS)
        expect(days(signedIn.data.token)).toBe(CUSTOMER_SESSION_DAYS)
      })

      it("renews no token that names an account, a shopper's, Admin's or Admin's session", async () => {
        const email = fresh("renewal")
        await shopper(email)
        const operator = { email: fresh("operator"), password: "operator-quiet-lantern" }
        await createOperator(container, operator)
        const { data: shop } = await signIn(email, PASSWORD)
        const { data: admin } = await api.post("/auth/user/emailpass", operator, quietly)
        const session = await api.post("/auth/session", {}, { headers: bearer(admin.token) })
        const cookie = String(session.headers["set-cookie"]).split(";")[0]!
        const refresh = (headers: Record<string, string>) =>
          api.post("/auth/token/refresh", {}, { headers, ...quietly })

        expect((await refresh(bearer(shop.token))).status).toBe(404)
        expect((await refresh(bearer(admin.token))).status).toBe(404)
        expect((await refresh({ cookie })).status).toBe(404)
      })

      it("renews no token that names an account, however its header is written", async () => {
        const email = fresh("written")
        await shopper(email)
        const { data: shop } = await signIn(email, PASSWORD)
        // Medusa reads the scheme in any case and the token after any whitespace, and ignores
        // what follows the token.
        const written = [
          `bearer ${shop.token}`,
          `BEARER ${shop.token}`,
          `Bearer  ${shop.token}`,
          `Bearer\t${shop.token}`,
          `Bearer ${shop.token} more`,
        ]

        const statuses = []
        for (const authorization of written) {
          const answer = await api.post(
            "/auth/token/refresh",
            {},
            { headers: { authorization }, ...quietly }
          )
          statuses.push(answer.status)
        }

        expect(statuses).toEqual([404, 404, 404, 404, 404])
      })

      it("makes a session for Admin's token alone, never a shopper's, signed in or registering", async () => {
        const email = fresh("sessions")
        await shopper(email)
        const { data: registering } = await api.post(
          "/auth/customer/emailpass/register",
          { email: fresh("registering"), password: PASSWORD },
          from()
        )
        const operator = { email: fresh("operator"), password: "operator-quiet-lantern" }
        await createOperator(container, operator)
        const { data: shop } = await signIn(email, PASSWORD)
        const { data: admin } = await api.post("/auth/user/emailpass", operator, quietly)
        // Medusa's session outlives the token it was made from: each request moves its end on.
        const session = (token: string) =>
          api.post("/auth/session", {}, { headers: bearer(token), ...quietly })

        for (const token of [shop.token, registering.token]) {
          const answer = await session(token)
          expect(answer.status).toBe(404)
          expect(answer.headers["set-cookie"]).toBeUndefined()
        }
        expect((await session(admin.token)).status).toBe(200)
      })

      it("signs in an account made before Register asked for a code, with a token that names it", async () => {
        const email = fresh("before")
        const { authIdentity } = await container
          .resolve(Modules.AUTH)
          .register("emailpass", { body: { email, password: PASSWORD } })
        const { result } = await createCustomerAccountWorkflow(container).run({
          input: { authIdentityId: authIdentity!.id, customerData: { email } },
        })

        const { status, data } = await signIn(email, PASSWORD)

        expect(status).toBe(200)
        expect(claimsOf(data.token).actor_id).toBe(result.id)
        expect(data).toEqual({ token: data.token })
      })

      it("signs in a registration whose code waits with a token that names no customer, and says the code waits", async () => {
        const email = fresh("halfway")
        await api.post("/auth/customer/emailpass/register", { email, password: PASSWORD }, from())

        const { status, data } = await signIn(email, PASSWORD)

        expect(status).toBe(200)
        expect(claimsOf(data.token).actor_id).toBe("")
        // The token alone and the flag: never the code's row (ADR 0130).
        expect(data).toEqual({ token: data.token, verification_required: true })
      })

      it("answers the Admin's email and password in plain words, with no token and no shopper made, and a wrong password on it with the neutral line", async () => {
        const operator = { email: fresh("operator"), password: "operator-quiet-lantern" }
        await createOperator(container, operator)

        const wrong = await signIn(operator.email, "not-the-password")
        const right = await signIn(operator.email, operator.password)

        expect(wrong.status).toBe(401)
        expect(wrong.data).toMatchObject({ code: "invalid_credentials" })
        expect(right.status).toBe(403)
        expect(right.data).toEqual({
          type: "not_allowed",
          code: "admin_email",
          message: customerMessage("admin_email"),
        })
        const customers = await container
          .resolve(Modules.CUSTOMER)
          .listCustomers({ email: operator.email })
        expect(customers).toEqual([])
        expect((await api.post("/auth/user/emailpass", operator, quietly)).status).toBe(200)
      })

      it("lets a shopper's password reach no sign-in but the store's: no other spelling, method or kind of account", async () => {
        const ip = freshIp()
        const email = fresh("spelled")
        await shopper(email)

        for (let failure = 1; failure <= 5; failure += 1) {
          const path = "/auth/Customer/emailpass"
          expect((await signIn(email, `guess-${failure}`, ip, path)).status).toBe(401)
        }
        expectRateLimited(await signIn(email, PASSWORD, ip))

        const body = { data: { email, password: PASSWORD }, ...from() }
        for (const path of [SIGN_IN, "/auth/%63ustomer/emailpass"]) {
          expect((await api.get(path, body)).status).toBe(404)
          expect((await api.head(path, body)).status).toBe(404)
        }
        for (const path of [
          "/auth/%63ustomer/emailpass",
          "/auth/customer/emailpas%73",
          "/auth/seller/emailpass",
        ]) {
          expect((await signIn(email, PASSWORD, freshIp(), path)).status).toBe(404)
        }
        expect((await signIn(email, PASSWORD, freshIp(), "/auth/user/emailpass")).status).toBe(401)
      })

      /** Forgot, as a caller that skips the storefront sends it. */
      const requestReset = (email: string, path = "/auth/customer/emailpass/reset-password") =>
        api.post(path, { identifier: email }, from())

      it("answers 201 to every reset request, and emails the link only to a shopper's password account", async () => {
        const member = fresh("forgetful")
        await shopper(member)
        const googleOnly = (
          await api.get("/store/customers/me", {
            headers: { ...headers, ...(await signInWithGoogle(api, headers)) },
          })
        ).data.customer.email as string
        const halfway = fresh("halfway")
        await api.post(
          "/auth/customer/emailpass/register",
          { email: halfway, password: PASSWORD },
          from()
        )
        const operator = { email: fresh("operator"), password: "operator-quiet-lantern" }
        await createOperator(container, operator)
        const nobody = fresh("nobody")

        for (const email of [nobody, halfway, operator.email, googleOnly, member.toUpperCase()]) {
          const answer = await requestReset(email)
          expect(answer.status).toBe(201)
        }

        expect((await resetTokenIn(member)).split(".")).toHaveLength(3)
        // The member's link arrived after the four others had their turn, so they sent nothing.
        await sleep(1_000)
        for (const email of [nobody, halfway, operator.email, googleOnly]) {
          expect(await inbox(email)).toEqual([])
        }
        expect((await requestReset("asha")).status).toBe(400)
      })

      it("keeps the password link out of every notification row", async () => {
        const email = fresh("unrowed")
        await shopper(email)
        expect((await requestReset(email)).status).toBe(201)
        const token = await resetTokenIn(email)

        const pg = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
        const rows = await pg.raw(
          "select count(*)::int as n from notification where data::text like ?",
          [`%${token.split(".")[2]}%`]
        )
        expect(rows.rows[0].n).toBe(0)
      })

      it("keeps Medusa's own reset and save routes to Admin's password: no other spelling or kind of account", async () => {
        const email = fresh("spelled")
        await shopper(email)

        for (const path of [
          "/auth/%63ustomer/emailpass/reset-password",
          "/auth/seller/emailpass/reset-password",
        ]) {
          expect((await requestReset(email, path)).status).toBe(404)
        }
        // Admin's own reset answers a shopper's email, and does nothing with it: the shopper's live
        // link still works after it.
        expect((await requestReset(email)).status).toBe(201)
        const live = await resetTokenIn(email)
        expect((await requestReset(email, "/auth/user/emailpass/reset-password")).status).toBe(201)
        const saved = await api.post(
          "/auth/customer/emailpass/update",
          { password: NEW_PASSWORD },
          { headers: { ...from().headers, ...bearer(live) }, ...quietly }
        )
        expect(saved.status).toBe(200)

        // A real link on another spelling of the save: Medusa's own check reads it first, and the
        // store's refusal follows, so the shared rule is never skipped and nothing is saved.
        expect((await requestReset(email)).status).toBe(201)
        const links = async () =>
          (await inbox(email)).filter(
            ({ subject }) => subject === "Your link to set a new password"
          )
        // The second link goes after its answer: wait for it, not the first, spent one.
        await eventually(async () => (await links()).length === 2)
        const save = await api.post(
          "/auth/%63ustomer/emailpas%73/update",
          { password: "password1" },
          { headers: { ...from().headers, ...bearer(await resetTokenIn(email)) }, ...quietly }
        )
        expect(save.status).toBe(404)
        expect((await signIn(email, NEW_PASSWORD)).status).toBe(200)
      })

      // What the storefront's Reset asks as it opens (ADR 0215): whether a link can still save. The
      // answer reads Medusa's own row for the live link, which its types leave out, so these cases
      // are what says that an upgrade changed it.
      const PASSWORD_LINK = "/auth/customer/emailpass/reset-password"

      /** What the backend says of a link, asked as Reset asks it: the token in a header alone. */
      const askAbout = async (token: string) => {
        const { status, data } = await api.get(PASSWORD_LINK, {
          headers: bearer(token),
          ...quietly,
        })
        return status === 200 ? data : status
      }

      /** Asks Forgot for a link, and waits for its email: the token of a link sent after the others. */
      const newLink = async (email: string): Promise<string> => {
        const before = (await passwordEmailsTo(email)).length
        expect((await requestReset(email)).status).toBe(201)
        await eventually(async () => (await passwordEmailsTo(email)).length > before)
        return resetTokenIn(email)
      }

      /** Saves a new password through a link, as Reset's Save does. */
      const saveThrough = async (token: string, password = NEW_PASSWORD) =>
        (
          await api.post(
            "/auth/customer/emailpass/update",
            { password },
            { headers: { ...from().headers, ...bearer(token) }, ...quietly }
          )
        ).status

      it("says a link is live however often it is asked, spends nothing, and says it is used once it saved", async () => {
        const email = fresh("asked")
        await shopper(email)
        const link = await newLink(email)

        expect(await askAbout(link)).toEqual({ link: "live" })
        expect(await askAbout(link)).toEqual({ link: "live" })
        expect(await saveThrough(link)).toBe(200)
        expect(await askAbout(link)).toEqual({ link: "used" })
      })

      it("says a newer link replaced a link, and that the older one is used once the newer one saved", async () => {
        const email = fresh("replaced")
        await shopper(email)
        const older = await newLink(email)
        const newer = await newLink(email)

        expect(await askAbout(older)).toEqual({ link: "replaced" })
        expect(await askAbout(newer)).toEqual({ link: "live" })
        expect(await saveThrough(older)).toBe(401)
        expect(await saveThrough(newer)).toBe(200)
        expect(await askAbout(older)).toEqual({ link: "used" })
        expect(await askAbout(newer)).toEqual({ link: "used" })

        // An earlier save says nothing of the links made after it.
        await sleep(1_100)
        const third = await newLink(email)
        const fourth = await newLink(email)
        expect(await askAbout(third)).toEqual({ link: "replaced" })
        expect(await askAbout(fourth)).toEqual({ link: "live" })
      })

      /**
       * Two requests for an email at once, as two tabs send them. The live link's row is held in
       * Postgres for half a second, when it can be read but not ended, so two requests that don't take
       * turns both find the link live.
       */
      const twiceAtOnce = async <T>(email: string, request: (nth: 0 | 1) => Promise<T>) => {
        const held = await container.resolve(ContainerRegistrationKeys.PG_CONNECTION).transaction()
        try {
          const row = await held.raw(
            "select id from auth_password_reset_token where entity_id = ? for update",
            [email]
          )
          expect(row.rows).toHaveLength(1)
          const answers = Promise.all([request(0), request(1)])
          await sleep(500)
          await held.commit()
          return await answers
        } finally {
          if (!held.isCompleted()) await held.rollback()
        }
      }

      it("leaves one link live when Forgot is asked twice at once for one email", async () => {
        const email = fresh("forgot-twice")
        await shopper(email)
        await newLink(email)

        await twiceAtOnce(email, () => requestReset(email))

        const links = await resetTokensIn(email, 3)
        const said = (await Promise.all(links.map(askAbout))).map(({ link }) => link)
        expect(said.sort()).toEqual(["live", "replaced", "replaced"])
      })

      it("saves one password when a link saves two at once, and that one signs in", async () => {
        const email = fresh("saved-twice")
        await shopper(email)
        const link = await newLink(email)
        const passwords = [NEW_PASSWORD, "copper-monsoon-kettle"] as const

        const answers = await twiceAtOnce(email, (nth) => saveThrough(link, passwords[nth]))

        expect([...answers].sort()).toEqual([200, 401])
        expect((await signIn(email, passwords[answers[0] === 200 ? 0 : 1])).status).toBe(200)
      })

      /**
       * A link as the store signs one, for an email Forgot sends none to, past its time, or made in a
       * second of the test's own.
       */
      const signedLink = async (
        email: string,
        { expiresIn = "900s", ...claims }: { expiresIn?: string | number; iat?: number } = {}
      ) => {
        const { http } = container.resolve(ContainerRegistrationKeys.CONFIG_MODULE).projectConfig
        const { jti } = await container
          .resolve(Modules.AUTH)
          .createPasswordResetToken({ entity_id: email, provider: "emailpass" })
        return generateJwtToken(
          {
            entity_id: email,
            provider: "emailpass",
            actor_type: "customer",
            purpose: "reset",
            ...claims,
          },
          {
            secret: http.jwtSecret as string,
            expiresIn,
            jwtOptions: { ...http.jwtOptions, jwtid: jti },
          }
        )
      }

      // A token carries whole seconds, so a save within a link's own second reads as no later.
      it("says a link made in the second of the save is used, and one made in the next is not", async () => {
        const email = fresh("second")
        await shopper(email)
        expect(await saveThrough(await newLink(email))).toBe(200)
        const [login] = await container
          .resolve(Modules.AUTH)
          .listProviderIdentities({ provider: "emailpass", entity_id: email })
        const savedAt = login!.provider_metadata!.password_updated_at as string
        const second = Math.floor(Date.parse(savedAt) / 1000)

        const during = await signedLink(email, { iat: second })
        const after = await signedLink(email, { iat: second + 1 })
        await signedLink(email)

        expect(await askAbout(during)).toEqual({ link: "used" })
        expect(await askAbout(after)).toEqual({ link: "replaced" })
      })

      it("refuses to say anything of a forged link, one past its time, or a token that is no password link", async () => {
        const email = fresh("forged")
        await shopper(email)
        const link = await signedLink(email)
        expect(await askAbout(link)).toEqual({ link: "live" })

        const [head, , signature] = link.split(".")
        const claims = { ...claimsOf(link), entity_id: fresh("someone") }
        const reaimed = Buffer.from(JSON.stringify(claims)).toString("base64url")
        expect(await askAbout(`${head}.${reaimed}.${signature}`)).toBe(401)
        expect(await askAbout(await signedLink(email, { expiresIn: -1 }))).toBe(401)
        expect(await askAbout((await signIn(email, PASSWORD)).data.token)).toBe(401)
        expect((await api.get(PASSWORD_LINK, quietly)).status).toBe(401)
      })

      it("refuses a link that Save refuses: the Admin's, a registration nobody finished's, and one spent with nothing saved", async () => {
        const operator = { email: fresh("operator"), password: "operator-quiet-lantern" }
        await createOperator(container, operator)
        const halfway = fresh("halfway")
        await api.post(
          "/auth/customer/emailpass/register",
          { email: halfway, password: PASSWORD },
          from()
        )
        for (const email of [operator.email, halfway]) {
          const link = await signedLink(email)
          expect(await askAbout(link)).toBe(401)
          expect(await saveThrough(link)).toBe(401)
        }

        // Another spelling of the save spends a link and saves nothing (ADR 0131), as a save that
        // stopped halfway would: no newer link has its place, so nothing may say that one was sent.
        const email = fresh("spent")
        await shopper(email)
        const spent = await newLink(email)
        const save = await api.post(
          "/auth/%63ustomer/emailpas%73/update",
          { password: NEW_PASSWORD },
          { headers: { ...from().headers, ...bearer(spent) }, ...quietly }
        )
        expect(save.status).toBe(404)
        expect(await askAbout(spent)).toBe(401)
      })
    })
  },
})
