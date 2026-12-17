import { randomInt } from "node:crypto"

import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { CLIENT_IP_HEADER, EMAIL_CODE, TURNSTILE_TOKEN_HEADER } from "@artisankatha/shared"

import { setupStore } from "../../src/scripts/setup-store"
import { createOperator } from "../helpers/admin"
import { codeIn, eventually, inbox } from "../helpers/ses"
import { accountHolder, clientIp } from "../helpers/shopper"
import { PASSING_TOKEN } from "../helpers/turnstile"
import {
  googleAccount,
  googleCode,
  reachGoogleFake,
  type GoogleClaims,
  type GoogleFake,
} from "../helpers/google"

jest.setTimeout(300_000)

// Signing in with Google (04 TMA.1, D.7, F.7; ADR-226): the booted backend
// with Medusa's own Google provider for customers, its token exchange and
// key read sent to the Google fake (helpers/google.ts, ADR-227), driven as
// the storefront's two route handlers drive it: start the flow, come back
// with Google's code and the state, and on a token that names no customer
// yet, the store's override of POST /store/customers and the one native
// refresh. A first sign-in makes a new customer from the identity's verified
// email whatever the body says, beside a pre-launch guest record of that
// email, which stays as it is; a returning account signs in to the same
// customer; Google's unverified email and a state the backend never issued
// are refused, the latter never exchanged; and a customer's token opens no
// Admin route.

type Api = Readonly<{
  get: (path: string, config?: object) => Promise<{ status: number; data: any }>
  post: (path: string, body?: unknown, config?: object) => Promise<{ status: number; data: any }>
}>

/** A token's claims, as the storefront reads `actor_id` off the callback's answer. */
const claimsOf = (token: string) =>
  JSON.parse(Buffer.from(token.split(".")[1]!, "base64url").toString("utf8")) as {
    actor_id: string
    exp: number
    iat: number
  }

const bearer = (token: string) => ({ authorization: `Bearer ${token}` })

medusaIntegrationTestRunner({
  moduleName: "account-google",
  testSuite: ({ api, getContainer }: { api: Api; getContainer: () => MedusaContainer }) => {
    describe("signing in with Google", () => {
      let container: MedusaContainer
      let headers: Record<string, string>
      let google: GoogleFake

      /** The flow's start: Medusa's answer is Google's address, with the state it keeps. */
      async function start(): Promise<string> {
        const { status, data } = await api.post("/auth/customer/google", {}, { headers })
        expect(status).toBe(200)
        return String(new URL(data.location).searchParams.get("state"))
      }

      /** Google's return to the callback with the account's code and a state. */
      const callback = (account: GoogleClaims, state: string) =>
        api.post(
          `/auth/customer/google/callback?code=${googleCode(account)}&state=${state}`,
          {},
          { headers, validateStatus: () => true }
        )

      /** Signs the account in as the storefront does; the session token, naming the customer. */
      async function signIn(account: GoogleClaims, body: object = {}): Promise<string> {
        const { status, data } = await callback(account, await start())
        expect(status).toBe(200)
        if (claimsOf(data.token).actor_id) return data.token
        const created = await api.post("/store/customers", body, {
          headers: { ...headers, ...bearer(data.token) },
        })
        expect(created.status).toBe(200)
        const refreshed = await api.post("/auth/token/refresh", {}, { headers: bearer(data.token) })
        expect(claimsOf(refreshed.data.token).actor_id).toBe(created.data.customer.id)
        return refreshed.data.token
      }

      const me = async (token: string) =>
        (await api.get("/store/customers/me", { headers: { ...headers, ...bearer(token) } })).data
          .customer

      beforeAll(async () => {
        container = getContainer()
        google = reachGoogleFake()
        const { publishableKey } = await setupStore(container)
        headers = { "x-publishable-api-key": String(publishableKey) }
      })

      afterAll(() => google.restore())

      it("makes a new customer from the verified email, ignoring the body's, and leaves a pre-launch guest record of that email as it is", async () => {
        const account = googleAccount({ email: `Guest-${Date.now()}@Example.com` })
        const email = account.email.toLowerCase()
        const customers = container.resolve(Modules.CUSTOMER)
        const guest = await customers.createCustomers({
          email,
          first_name: "Before",
          has_account: false,
        })

        const token = await signIn(account, {
          email: "someone-else@example.com",
          first_name: "Eve",
        })

        const customer = await me(token)
        expect(customer).toMatchObject({
          email,
          first_name: "Asha",
          last_name: "Sen",
          has_account: true,
        })
        expect(customer.id).not.toBe(guest.id)
        expect(await customers.listCustomers({ email: "someone-else@example.com" })).toEqual([])
        const [unchanged] = await customers.listCustomers({ id: guest.id })
        expect(unchanged).toMatchObject({ email, first_name: "Before", has_account: false })
        // The session lasts its fixed 30 days (04 D.7).
        const { iat, exp } = claimsOf(token)
        expect(exp - iat).toBe(30 * 24 * 60 * 60)
      })

      it("signs a returning account in to the same customer, with no second account", async () => {
        const account = googleAccount()
        const first = await me(await signIn(account))

        const { status, data } = await callback(account, await start())

        expect(status).toBe(200)
        expect(claimsOf(data.token).actor_id).toBe(first.id)
        const customers = container.resolve(Modules.CUSTOMER)
        expect(await customers.listCustomers({ email: account.email })).toHaveLength(1)
      })

      it("refuses an email Google has not verified, and makes no identity or customer", async () => {
        const account = googleAccount({ email_verified: false })

        const { status, data } = await callback(account, await start())

        expect(status).toBe(401)
        expect(data.token).toBeUndefined()
        const identities = await container
          .resolve(Modules.AUTH)
          .listProviderIdentities({ provider: "google", entity_id: account.sub })
        expect(identities).toEqual([])
      })

      it("refuses a state the backend never issued, without exchanging the code", async () => {
        const account = googleAccount()
        const before = google.exchanges.length

        const { status, data } = await callback(account, "a-state-nobody-issued")

        expect(status).toBe(401)
        expect(data.token).toBeUndefined()
        expect(google.exchanges.length).toBe(before)
      })

      it("refuses a second account on the identity of one that exists", async () => {
        const account = googleAccount()
        const { data } = await callback(account, await start())
        const first = await api.post(
          "/store/customers",
          {},
          {
            headers: { ...headers, ...bearer(data.token) },
          }
        )
        expect(first.status).toBe(200)

        const again = await api.post(
          "/store/customers",
          {},
          {
            headers: { ...headers, ...bearer(data.token) },
            validateStatus: () => true,
          }
        )

        expect(again.status).toBeGreaterThanOrEqual(400)
        const customers = container.resolve(Modules.CUSTOMER)
        expect(await customers.listCustomers({ email: account.email })).toHaveLength(1)
      })

      it("opens no Admin route with a customer's token", async () => {
        const token = await signIn(googleAccount())

        const { status } = await api.get("/admin/orders", {
          headers: bearer(token),
          validateStatus: () => true,
        })

        expect(status).toBe(401)
      })
    })

    // The store's own cases (ADR 0134): what a Google sign-in does with an email that a password
    // sign-in or the Admin already holds, and the kinds of account Google signs in.
    describe("a Google sign-in on an email that is taken", () => {
      let container: MedusaContainer
      let headers: Record<string, string>
      let google: GoogleFake

      async function start(actor = "customer") {
        return api.post(`/auth/${actor}/google`, {}, { headers, validateStatus: () => true })
      }

      /**
       * Google's return, then the account the store makes for it: the answer to POST
       * /store/customers.
       */
      async function makeAccount(account: GoogleClaims) {
        const started = await start()
        const state = String(new URL(started.data.location).searchParams.get("state"))
        const { data } = await api.post(
          `/auth/customer/google/callback?code=${googleCode(account)}&state=${state}`,
          {},
          { headers }
        )
        return api.post(
          "/store/customers",
          {},
          { headers: { ...headers, ...bearer(data.token) }, validateStatus: () => true }
        )
      }

      const googleSignIns = (account: GoogleClaims) =>
        container
          .resolve(Modules.AUTH)
          .listProviderIdentities({ provider: "google", entity_id: account.sub })

      beforeAll(async () => {
        container = getContainer()
        google = reachGoogleFake()
        const { publishableKey } = await setupStore(container)
        headers = { "x-publishable-api-key": String(publishableKey) }
      })

      afterAll(() => google.restore())

      it("refuses to join a password account on an address Google doesn't host, and keeps no Google sign-in", async () => {
        const email = `member-${Date.now()}@example.com`
        await accountHolder(api, headers, email)
        const account = googleAccount({ email })

        const answer = await makeAccount(account)

        expect(answer.status).toBe(409)
        expect(answer.data).toMatchObject({
          code: "account_exists",
          details: { sign_in: "password" },
        })
        expect(await googleSignIns(account)).toEqual([])
        expect(await container.resolve(Modules.CUSTOMER).listCustomers({ email })).toHaveLength(1)
        expect(await inbox(email)).not.toContainEqual(
          expect.objectContaining({ subject: "You can now sign in with Google" })
        )
      })

      /**
       * Registers an email with a password, from an address of its own; the registration's token.
       */
      async function register(email: string): Promise<string> {
        const ip = `10.${randomInt(0, 256)}.${randomInt(0, 256)}.${randomInt(1, 255)}`
        const { data } = await api.post(
          "/auth/customer/emailpass/register",
          { email, password: "quiet-lantern-river" },
          { headers: { [CLIENT_IP_HEADER]: ip, [TURNSTILE_TOKEN_HEADER]: PASSING_TOKEN } }
        )
        return data.token
      }

      it("refuses a registration whose code is confirmed but whose account isn't made, and replaces one nobody confirmed", async () => {
        const waiting = `waiting-${Date.now()}@gmail.com`
        const token = await register(waiting)
        const code = {
          entity_id: waiting,
          entity_type: EMAIL_CODE.entity_type,
          code_provider: EMAIL_CODE.provider,
        }
        await api.post("/auth/verification/request", code, { headers: bearer(token) })
        const typed = { code: await codeIn(waiting), code_provider: EMAIL_CODE.provider }
        expect(
          (await api.post("/auth/verification/confirm", typed, { headers: bearer(token) })).status
        ).toBe(200)
        const refused = await makeAccount(googleAccount({ email: waiting }))
        expect(refused.status).toBe(409)
        expect(refused.data).toMatchObject({ details: { sign_in: "password" } })

        const halfway = `halfway-${Date.now()}@example.com`
        await register(halfway)
        expect((await makeAccount(googleAccount({ email: halfway }))).status).toBe(200)
        expect(
          await container
            .resolve(Modules.AUTH)
            .listProviderIdentities({ provider: "emailpass", entity_id: halfway })
        ).toEqual([])
      })

      it("refuses the Admin's email whichever way in, and makes no shopper", async () => {
        const email = `owner-${Date.now()}@gmail.com`
        await createOperator(container, { email, password: "operator-quiet-lantern" })

        const answer = await makeAccount(googleAccount({ email }))

        expect(answer.status).toBe(403)
        expect(answer.data).toMatchObject({ code: "admin_email" })
        expect(await container.resolve(Modules.CUSTOMER).listCustomers({ email })).toEqual([])
      })

      it("starts Google for a shopper alone: Admin and any other kind of account are refused", async () => {
        for (const actor of ["user", "seller"]) {
          const answer = await start(actor)
          expect(answer.status).toBeGreaterThanOrEqual(400)
          expect(answer.data.location).toBeUndefined()
        }
      })
    })

    // Connect Google on Your details (ADR 0136): the store's own route joins the Google sign-in the
    // shopper just made to the signed-in account, when Google's verified email is the account's own,
    // whoever hosts the address. Sign in's own Google path keeps its Gmail rule above.
    describe("connecting Google to a signed-in account", () => {
      let container: MedusaContainer
      let headers: Record<string, string>
      let google: GoogleFake

      const JOINED = "You can now sign in with Google"

      /** Google's sign-in as the storefront's callback makes it: the token Medusa answers for it. */
      async function googleToken(account: GoogleClaims): Promise<string> {
        const started = await api.post("/auth/customer/google", {}, { headers })
        const state = String(new URL(started.data.location).searchParams.get("state"))
        const { status, data } = await api.post(
          `/auth/customer/google/callback?code=${googleCode(account)}&state=${state}`,
          {},
          { headers }
        )
        expect(status).toBe(200)
        return data.token
      }

      /** Connect Google as Your details sends it: the session, the shopper's address, the token. */
      const connect = (session: Record<string, string>, token: string) =>
        api.post(
          "/store/customers/me/google",
          { token },
          {
            headers: { ...headers, ...session, [CLIENT_IP_HEADER]: clientIp() },
            validateStatus: () => true,
          }
        )

      const customerOf = async (session: Record<string, string>) =>
        (await api.get("/store/customers/me", { headers: { ...headers, ...session } })).data
          .customer as { id: string; email: string }

      /** The join's notices an address took. */
      const notices = async (email: string) =>
        (await inbox(email)).filter(({ subject }) => subject === JOINED)

      const googleSignIns = (account: GoogleClaims) =>
        container
          .resolve(Modules.AUTH)
          .listProviderIdentities(
            { provider: "google", entity_id: account.sub },
            { relations: ["auth_identity"] }
          )

      beforeAll(async () => {
        container = getContainer()
        google = reachGoogleFake()
        const { publishableKey } = await setupStore(container)
        headers = { "x-publishable-api-key": String(publishableKey) }
      })

      afterAll(() => google.restore())

      it("joins the Google sign-in to the account when its verified email is the account's, on an address Google doesn't host, and says so by email", async () => {
        const email = `connect-${Date.now()}@example.com`
        const session = await accountHolder(api, headers, email)
        const { id } = await customerOf(session)
        const account = googleAccount({ email })

        const answer = await connect(session, await googleToken(account))

        expect(answer.status).toBe(200)
        expect(answer.data).toEqual({ sign_in_methods: { google: true, password: true } })
        const [joined] = await googleSignIns(account)
        expect(joined?.auth_identity?.app_metadata).toMatchObject({ customer_id: id })
        // Google's sign-in now comes back signed in to the account.
        expect(claimsOf(await googleToken(account)).actor_id).toBe(id)
        await eventually(async () => (await notices(email)).length === 1)
        expect(await container.resolve(Modules.CUSTOMER).listCustomers({ email })).toHaveLength(1)
      })

      it("refuses a Google sign-in whose email isn't the account's, and joins nothing", async () => {
        const email = `connect-other-${Date.now()}@example.com`
        const session = await accountHolder(api, headers, email)
        const account = googleAccount({ email: `someone-else-${Date.now()}@example.com` })

        const answer = await connect(session, await googleToken(account))

        expect(answer.status).toBe(400)
        expect(answer.data).toMatchObject({ type: "invalid_data" })
        const [kept] = await googleSignIns(account)
        expect(kept?.auth_identity?.app_metadata?.customer_id).toBeUndefined()
        expect(await notices(email)).toEqual([])
        expect(await notices(account.email)).toEqual([])
      })

      it("refuses a request without a session, which the same press with the session passes", async () => {
        const email = `connect-session-${Date.now()}@example.com`
        const session = await accountHolder(api, headers, email)
        const account = googleAccount({ email })
        const token = await googleToken(account)

        const answer = await connect({}, token)

        expect(answer.status).toBe(401)
        const [kept] = await googleSignIns(account)
        expect(kept?.auth_identity?.app_metadata?.customer_id).toBeUndefined()
        expect((await connect(session, token)).status).toBe(200)
      })

      it("refuses a token that isn't a Google sign-in: the account's own session, or one nobody signed", async () => {
        const email = `connect-token-${Date.now()}@example.com`
        const session = await accountHolder(api, headers, email)
        const own = session.authorization!.replace(/^Bearer /, "")
        const [head, claims] = own.split(".")
        const unsigned = `${head}.${claims}.not-medusas-signature`

        const answers = await Promise.all([own, unsigned].map((token) => connect(session, token)))

        expect(answers.map(({ status }) => status)).toEqual([400, 400])
        const methods = await api.get("/store/customers/me/sign-in-methods", {
          headers: { ...headers, ...session },
        })
        expect(methods.data).toEqual({ sign_in_methods: { google: false, password: true } })
      })

      it("answers a second press for a sign-in that already names the account the same, with no second email", async () => {
        const email = `connect-again-${Date.now()}@example.com`
        const session = await accountHolder(api, headers, email)
        const token = await googleToken(googleAccount({ email }))
        expect((await connect(session, token)).status).toBe(200)
        await eventually(async () => (await notices(email)).length === 1)

        const again = await connect(session, token)

        expect(again.status).toBe(200)
        expect(again.data).toEqual({ sign_in_methods: { google: true, password: true } })
        // The notice's send has had its time: still the one.
        await new Promise((resolve) => setTimeout(resolve, 1_000))
        expect(await notices(email)).toHaveLength(1)
      })

      it("signs a joined Google sign-in's session out once the account's password is saved, as it does a password session's (ADR 0131)", async () => {
        const email = `connect-reset-${Date.now()}@example.com`
        const session = await accountHolder(api, headers, email)
        const account = googleAccount({ email })
        expect((await connect(session, await googleToken(account))).status).toBe(200)
        const asGoogle = {
          headers: { ...headers, authorization: `Bearer ${await googleToken(account)}` },
          validateStatus: () => true,
        }
        expect((await api.get("/store/customers/me", asGoogle)).status).toBe(200)

        // Whole seconds: the cut-off is a second after the token was issued. Medusa's own save of a
        // password, as the reset link's save makes it, records the time.
        await new Promise((resolve) => setTimeout(resolve, 1_100))
        await container
          .resolve(Modules.AUTH)
          .updateProvider("emailpass", { entity_id: email, password: "brass-kettle-monsoon" })

        expect((await api.get("/store/customers/me", asGoogle)).status).toBe(401)
        expect((await api.get("/store/customers/me/orders", asGoogle)).status).toBe(401)
      })
    })
  },
})
