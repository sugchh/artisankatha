import { randomInt } from "node:crypto"

import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
  CLIENT_IP_HEADER,
  CUSTOMER_SESSION_DAYS,
  // @ts-expect-error slice 51: the shared package has no emailed code yet
  EMAIL_CODE,
  // @ts-expect-error slice 53: the shared package has no password link yet
  STOREFRONT_ROUTES,
  // @ts-expect-error slice 55: the shared package has no security check yet
  TURNSTILE_TOKEN_HEADER,
  customerMessage,
  // @ts-expect-error slice 53: the shared package has no sign-out cut-off yet
  readCustomerMeta,
} from "@artisankatha/shared"

import { setupStore } from "../../src/scripts/setup-store"
import { createOperator } from "../helpers/admin"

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
// The old file comes whole (ADR 0093). Every one of its cases waits: each makes
// its account through the emailed code (slice 51), or resets a password (slice
// 53), or reads Google (slice 54) or the security check (slice 55). The
// store's own cases below prove Sign in's answers and its limit now.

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

const PASSWORD = "quiet-lantern-river"
const SIGN_IN = "/auth/customer/emailpass"
const NEW_PASSWORD = "brass-kettle-monsoon"

medusaIntegrationTestRunner({
  moduleName: "account-password",
  testSuite: ({ api, getContainer }: { api: Api; getContainer: () => MedusaContainer }) => {
    describe("signing in with a password, and resetting a forgotten one", () => {
      let container: MedusaContainer
      let headers: Record<string, string>
      // @ts-expect-error slice 54: no account signs in with Google yet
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
          // @ts-expect-error slice 55: no security check yet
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

      // @ts-expect-error slice 55: no security check yet
      const requestReset = (email: string, ip = freshIp(), turnstile = PASSING_TOKEN) =>
        api.post(
          "/auth/customer/emailpass/reset-password",
          { identifier: email },
          from(ip, { [TURNSTILE_TOKEN_HEADER]: turnstile })
        )

      const saveNewPassword = (resetToken: string, password: string, ip = freshIp()) =>
        api.post("/auth/customer/emailpass/update", { password }, from(ip, bearer(resetToken)))

      /** The 6-digit code of the newest code email to the address. */
      async function codeFor(email: string): Promise<string> {
        // @ts-expect-error slice 51: no code is emailed yet
        await eventually(async () => (await inbox(email)).length > 0)
        // @ts-expect-error slice 51: no code is emailed yet
        const [newest] = await inbox(email)
        // @ts-expect-error slice 51: no code is emailed yet
        const code = (await messageText(newest!.ID)).match(/\b\d{6}\b/)?.[0]
        if (!code) throw new Error("the code email carried no code")
        return code
      }

      /** The token in the newest password email's link, once one has arrived. */
      async function resetTokenFor(email: string): Promise<string> {
        const resets = async () =>
          // @ts-expect-error slice 53: no password link is emailed yet
          (await inbox(email)).filter(
            // @ts-expect-error slice 53: no password link is emailed yet
            ({ Subject }) => Subject === "Your link to set a new password"
          )
        // @ts-expect-error slice 53: no password link is emailed yet
        await eventually(async () => (await resets()).length > 0)
        const [newest] = await resets()
        // @ts-expect-error slice 53: no password link is emailed yet
        const link = (await messageText(newest!.ID)).match(
          new RegExp(`${STOREFRONT_ROUTES.resetLink("")}([A-Za-z0-9_.-]+)`)
        )
        if (!link) throw new Error("the password email carried no link")
        return link[1]!
      }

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

      const asCustomer = (token: string) => ({
        headers: { ...headers, ...bearer(token) },
        ...quietly,
      })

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

      it.skip("slice 51: answers a wrong password and an unknown email the same, and signs the account in with its password", async () => {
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

      it.skip("slice 51: signs in an identity whose code was confirmed but which has no account yet, with a token the account is made for", async () => {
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

      it.skip("slice 51: refuses the sixth failure in 15 minutes for one email, and a success clears the email's count", async () => {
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
        expect(blocked.data.details.retry_after).toBeGreaterThan(14 * 60)
      })

      it.skip("slice 51: refuses the sixth failure in 15 minutes from one address, and never counts its successes", async () => {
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

      it.skip("slice 51: refuses the eleventh registration, code or reset request in an hour for one email, however often it registers again", async () => {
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

      it.skip("slice 51: refuses the eleventh registration, code or reset request in an hour from one address", async () => {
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

      it.skip("slice 51: takes five tries at a code, then refuses even the right one", async () => {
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

      it.skip("slice 53: answers 201 to every reset request and emails the link only to a password account", async () => {
        const member = fresh("forgetful")
        await passwordAccount(member)
        const nobody = fresh("nobody")
        // @ts-expect-error slice 54: no account signs in with Google yet
        const googleOnly = googleAccount()
        const started = await api.post("/auth/customer/google", {}, { headers })
        const state = String(new URL(started.data.location).searchParams.get("state"))
        const signedIn = await api.post(
          // @ts-expect-error slice 54: no account signs in with Google yet
          `/auth/customer/google/callback?code=${googleCode(googleOnly)}&state=${state}`,
          {},
          { headers }
        )
        await makeAccount(signedIn.data.token)

        // @ts-expect-error slice 55: no security check yet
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
        // @ts-expect-error slice 53: no password link is emailed yet
        await sleep(1_000)
        // @ts-expect-error slice 53: no password link is emailed yet
        expect(await inbox(nobody)).toEqual([])
        // @ts-expect-error slice 53: no password link is emailed yet
        expect(await inbox(googleOnly.email)).toEqual([])
      })

      it.skip("slice 53: saves a new password through the link, once, and refuses every token issued before it", async () => {
        const email = fresh("reset")
        const { token: old, customerId } = await passwordAccount(email)
        const [region] = await container.resolve(Modules.REGION).listRegions({}, { take: 1 })
        const { cart } = (
          await api.post("/store/carts", { region_id: region!.id }, { headers: { ...headers } })
        ).data
        // Whole seconds: the cut-off is a second after the old token was issued.
        // @ts-expect-error slice 53: no password link is emailed yet
        await sleep(1_100)
        expect((await requestReset(email)).status).toBe(201)
        const resetToken = await resetTokenFor(email)

        const weak = await saveNewPassword(resetToken, "password1")
        expect(weak.status).toBe(400)
        expect((await api.get("/store/customers/me", asCustomer(old))).status).toBe(200)

        const saved = await saveNewPassword(resetToken, NEW_PASSWORD)
        expect(saved.status).toBe(200)
        expect((await saveNewPassword(resetToken, `${NEW_PASSWORD}-again`)).status).toBe(401)

        const customer = await container.resolve(Modules.CUSTOMER).retrieveCustomer(customerId)
        const cutOff = readCustomerMeta(customer.metadata)?.sessions_valid_after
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
        // @ts-expect-error slice 53: no password link is emailed yet
        await sleep(1_100)
        expect((await saveNewPassword(resetToken, `${NEW_PASSWORD}-later`)).status).toBe(401)
        expect((await api.get("/store/customers/me", asCustomer(signedIn.data.token))).status).toBe(
          200
        )
        const unchanged = await container.resolve(Modules.CUSTOMER).retrieveCustomer(customerId)
        expect(readCustomerMeta(unchanged.metadata)?.sessions_valid_after).toBe(cutOff)
      })

      it.skip("slice 53: refuses an account update that carries metadata, so the token signed in after a reset cannot undo its sign-out, and saves the name and phone", async () => {
        const email = fresh("details")
        const { token: old, customerId } = await passwordAccount(email)
        // Whole seconds: the cut-off is a second after the old token was issued.
        // @ts-expect-error slice 53: no password link is emailed yet
        await sleep(1_100)
        expect((await requestReset(email)).status).toBe(201)
        expect((await saveNewPassword(await resetTokenFor(email), NEW_PASSWORD)).status).toBe(200)
        const { token } = (await signIn(email, NEW_PASSWORD)).data
        const customers = container.resolve(Modules.CUSTOMER)
        const cutOff = readCustomerMeta(
          (await customers.retrieveCustomer(customerId)).metadata
        )?.sessions_valid_after
        expect(cutOff).toBeDefined()

        for (const metadata of [
          { sessions_valid_after: null },
          { v: 1, sessions_valid_after: "2020-01-01T00:00:00.000Z" },
          {},
          null,
        ]) {
          const refused = await api.post(
            "/store/customers/me",
            { first_name: "Mallory", metadata },
            asCustomer(token)
          )
          expect(refused.status).toBe(400)
          expect(refused.data.type).toBe("invalid_data")
        }
        const kept = await customers.retrieveCustomer(customerId)
        expect(kept.first_name).toBe("Asha")
        expect(readCustomerMeta(kept.metadata)?.sessions_valid_after).toBe(cutOff)
        expect((await api.get("/store/customers/me", asCustomer(old))).status).toBe(401)

        const saved = await api.post(
          "/store/customers/me",
          { first_name: "Asha", last_name: "Roy", phone: "+919876543210" },
          asCustomer(token)
        )
        expect(saved.status).toBe(200)
        expect(saved.data.customer).toMatchObject({
          first_name: "Asha",
          last_name: "Roy",
          phone: "+919876543210",
        })
        const updated = await customers.retrieveCustomer(customerId)
        expect(readCustomerMeta(updated.metadata)?.sessions_valid_after).toBe(cutOff)
      })

      it.skip("slice 53: lets a shopper locked out by wrong passwords sign in once the new password is saved", async () => {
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

    // The store's own cases (ADR 0093): Sign in's answers and its limit on tries, with accounts
    // made as Register makes them now, while the emailed code waits for slice 51.
    describe("the store's sign-in", () => {
      let container: MedusaContainer
      let headers: Record<string, string>

      const quietly = { validateStatus: () => true }

      /** The headers of a request from one address, as the storefront forwards it. */
      const from = (ip = freshIp()) => ({ headers: { [CLIENT_IP_HEADER]: ip }, ...quietly })

      const signIn = (email: string, password: string, ip = freshIp(), path = SIGN_IN) =>
        api.post(path, { email, password }, from(ip))

      /** A shopper's account, made as Register makes it: the sign-in, then the customer. */
      async function shopper(email: string): Promise<string> {
        const { data } = await api.post(
          "/auth/customer/emailpass/register",
          { email, password: PASSWORD },
          from()
        )
        const made = await api.post(
          "/store/customers",
          { email, first_name: "Asha", last_name: "Sen" },
          { headers: { ...headers, ...bearer(data.token) }, ...quietly }
        )
        expect(made.status).toBe(200)
        return made.data.customer.id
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
        const { publishableKey } = await setupStore(container)
        headers = { "x-publishable-api-key": publishableKey }
      })

      it("answers a wrong password and an unknown email with the one invalid_credentials, and signs in with the email in any case", async () => {
        const email = fresh("member")
        const customerId = await shopper(email)

        const wrong = await signIn(email, "not-the-password")
        const unknown = await signIn(fresh("nobody"), PASSWORD)

        expect(wrong.status).toBe(401)
        expect(wrong.data).toEqual({
          type: "not_allowed",
          code: "invalid_credentials",
          message: customerMessage("invalid_credentials"),
        })
        expect(unknown.status).toBe(401)
        expect(unknown.data).toEqual(wrong.data)
        const right = await signIn(` ${email.toUpperCase()}`, PASSWORD)
        expect(right.status).toBe(200)
        expect(claimsOf(right.data.token).actor_id).toBe(customerId)
      })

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
        await api.post(
          "/store/customers",
          { email, first_name: "Asha", last_name: "Sen" },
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

      it("signs in a registration left half-made with a token that names no customer", async () => {
        const email = fresh("halfway")
        await api.post("/auth/customer/emailpass/register", { email, password: PASSWORD }, from())

        const { status, data } = await signIn(email, PASSWORD)

        expect(status).toBe(200)
        expect(claimsOf(data.token).actor_id).toBe("")
      })

      it("refuses the sixth failure in 15 minutes for one email, and a success clears the email's count", async () => {
        const email = fresh("guessed")
        await shopper(email)

        for (let failure = 1; failure <= 4; failure += 1) {
          expect((await signIn(email, `guess-${failure}`)).status).toBe(401)
        }
        expect((await signIn(email, PASSWORD)).status).toBe(200)
        for (let failure = 1; failure <= 5; failure += 1) {
          expect((await signIn(email, `guess-again-${failure}`)).status).toBe(401)
        }

        expectRateLimited(await signIn(email, PASSWORD))
      })

      it("refuses the sixth failure in 15 minutes from one address, and never counts its successes", async () => {
        const ip = freshIp()
        const email = fresh("neighbour")
        await shopper(email)

        for (let success = 1; success <= 6; success += 1) {
          expect((await signIn(email, PASSWORD, ip)).status).toBe(200)
        }
        for (let failure = 1; failure <= 5; failure += 1) {
          expect((await signIn(fresh("sprayed"), PASSWORD, ip)).status).toBe(401)
        }

        expectRateLimited(await signIn(email, PASSWORD, ip))
        expect((await signIn(email, PASSWORD)).status).toBe(200)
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
    })
  },
})
