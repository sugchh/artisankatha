import { randomUUID } from "node:crypto"
import { globSync, readFileSync } from "node:fs"
import path from "node:path"

import { BUSINESS, CLIENT_IP_HEADER, TURNSTILE_TOKEN_HEADER, toPaise } from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import {
  ContainerRegistrationKeys,
  FulfillmentWorkflowEvents,
  Modules,
} from "@medusajs/framework/utils"
import { removeCustomerAccountWorkflow } from "@medusajs/medusa/core-flows"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { overrideClock } from "../../src/lib/clock"
import { runFollowUpJob } from "../../src/lib/finish-follow-ups"
import { mailboxKey } from "../../src/lib/mailbox"
import { mailboxLock } from "../../src/lib/pay-limits"
import { reconcilePaymentAttempts } from "../../src/lib/reconcile-attempts"
import { CHECKOUT_MODULE } from "../../src/modules/checkout"
import { REFUND_ATTEMPT_STATUSES } from "../../src/modules/checkout/attempt"
import type CheckoutModuleService from "../../src/modules/checkout/service"
import { LOGISTICS_MODULE } from "../../src/modules/logistics"
import type LogisticsModuleService from "../../src/modules/logistics/service"
import { setupStore } from "../../src/scripts/setup-store"
import { checkoutAddress } from "../helpers/address"
import { signInOperator } from "../helpers/admin"
import { catalogFixture, createPiece, type CreatedPiece } from "../helpers/catalog"
import { eventsHaveRun, loseEvents } from "../helpers/events"
import { googleAccount, googleCode, reachGoogleFake, type GoogleFake } from "../helpers/google"
import { orderPlacer, recordedCaptures, shipOrder, type OrderPlacer } from "../helpers/orders"
import { standInRazorpay } from "../helpers/razorpay"
import { recordSentry } from "../helpers/sentry"
import { eventually, orderLinkTokenIn, resetTokenIn, sentWith } from "../helpers/ses"
import { courierScan, standInShiprocket } from "../helpers/shiprocket"
import { accountHolder, clientIp } from "../helpers/shopper"

jest.setTimeout(300_000)

// Closing an account (ADR 0217), on the booted backend with its real routes: Admin's Delete on a customer
// erases who the shopper is, ends every session, and leaves each order with all that it needs.

const KOLKATA = "700029"
const MINUTE = 60_000
const HOUR = 60 * MINUTE

const razorpay = standInRazorpay()
standInShiprocket()

type Headers = Record<string, string>

medusaIntegrationTestRunner({
  moduleName: "close-account",
  testSuite: ({ api, getContainer, dbConnection }) => {
    describe("Admin's Delete on a customer", () => {
      let container: MedusaContainer
      let storefront: Headers
      let admin: Headers
      let regionId: string
      let placer: OrderPlacer
      let piece: CreatedPiece
      let google: GoogleFake
      let restoreClock: () => void = () => {}
      let offset = 0

      beforeAll(async () => {
        google = reachGoogleFake()
        container = getContainer()
        restoreClock = overrideClock(() => new Date(Date.now() + offset))
        const { publishableKey } = await setupStore(container)
        storefront = { "x-publishable-api-key": String(publishableKey) }
        admin = await signInOperator(container, api)
        const { data: regions } = await container
          .resolve(ContainerRegistrationKeys.QUERY)
          .graph({ entity: "region", fields: ["id"] })
        regionId = regions[0]!.id
        placer = orderPlacer({ api, headers: storefront, regionId, razorpay })
        const fixture = await catalogFixture(container)
        piece = await createPiece(container, fixture, {
          ...{ handle: "closing-diary", title: "Kantha Diary", sku: "KANTHA-DIA-001", price: 299 },
          ...{ stocked: 400 },
        })
      })

      // Each case has the database as beforeAll leaves it, and the stand-in numbers its orders anew.
      beforeEach(() => {
        offset = 0
        razorpay.reset()
      })
      afterEach(() => eventsHaveRun())
      afterAll(() => {
        restoreClock()
        google.restore()
      })

      /** A shopper whose every detail no other row of the store has. */
      const newShopper = () => {
        const tag = randomUUID().slice(0, 8)
        return {
          email: `rukmini.${tag}@gmail.com`,
          first_name: `Rukmini${tag}`,
          last_name: `Devi${tag}`,
          phone: `+919${String(parseInt(tag, 16)).padStart(10, "0").slice(-9)}`,
          street: `House ${tag}`,
        }
      }
      type Shopper = ReturnType<typeof newShopper>

      const addressOf = ({ first_name, last_name, phone, street }: Shopper) =>
        checkoutAddress({ first_name, last_name, phone, address_1: street, postal_code: KOLKATA })

      /** An account in that shopper's name, with the number and a saved address: its token and its id. */
      const open = async (who: Shopper) => {
        const as = {
          headers: { ...storefront, ...(await accountHolder(api, storefront, who.email)) },
        }
        const { first_name, last_name, phone } = who
        await api.post("/store/customers/me", { first_name, last_name, phone }, as)
        const { data } = await api.post(
          "/store/customers/me/addresses",
          { ...addressOf(who), is_default_shipping: true },
          as
        )
        return { as, id: data.customer.id as string }
      }

      /** Comes back from Google signed in under this email: the token, which may name no customer yet. */
      const callbackOf = async ({ email }: Shopper): Promise<string> => {
        const { data: started } = await api.post(
          "/auth/customer/google",
          {},
          { headers: storefront }
        )
        const state = new URL(started.location).searchParams.get("state")
        const code = googleCode(googleAccount({ email }))
        const callback = `/auth/customer/google/callback?code=${code}&state=${state}`
        return (await api.post(callback, {}, { headers: storefront })).data.token
      }

      /** Signs in with Google under the account's email, which joins the account: that sign-in's token. */
      const joinGoogle = async (who: Shopper) => {
        const registration = { authorization: `Bearer ${await callbackOf(who)}` }
        await api.post("/store/customers", {}, { headers: { ...storefront, ...registration } })
        const { data: named } = await api.post("/auth/token/refresh", {}, { headers: registration })
        return { headers: { ...storefront, authorization: `Bearer ${named.token}` } }
      }

      /** A bag of one piece that goes to the shopper's own address, whichever was typed before. */
      const bagOf = async (as: { headers: Headers }, who: Shopper) => {
        const its = await placer.deliveredBag([{ piece }], KOLKATA, as.headers)
        const typed = addressOf(who)
        await api.post(
          `/store/carts/${its.cartId}`,
          { shipping_address: typed, billing_address: typed },
          as
        )
        return its
      }

      const press = ({ cartId, as, total }: Awaited<ReturnType<typeof bagOf>>, provider: string) =>
        api.post(
          `/store/carts/${cartId}/payment-attempts`,
          { provider, total_paise: toPaise(total) },
          {
            headers: {
              ...as.headers,
              [CLIENT_IP_HEADER]: clientIp(),
              [TURNSTILE_TOKEN_HEADER]: "any",
            },
            validateStatus: () => true,
          }
        )

      /** Places a cash order of the bag: its id. */
      const ordered = async (its: Awaited<ReturnType<typeof bagOf>>): Promise<string> => {
        const { status, data } = await press(its, "cod")
        if (status !== 200) throw new Error(`Place order answered ${status}: ${data.message}`)
        await eventsHaveRun()
        return data.order.id
      }

      /** What Admin's page reads of an order, but for the customer: its rows, its parcel and its invoice. */
      const inAdmin = async (orderId: string) => {
        const fields =
          "id,email,customer_id,status,payment_status,fulfillment_status,total,metadata,*items,*shipping_address,*billing_address,*payment_collections.payments,*fulfillments.labels"
        const { data } = await api.get(`/admin/orders/${orderId}?fields=${fields}`, {
          headers: admin,
        })
        const invoice = await api.get(`/admin/orders/${orderId}/documents/invoice`, {
          headers: admin,
          responseType: "arraybuffer",
        })
        const { customer: _customer, ...order } = data.order
        return { order, invoice: invoice.status }
      }

      /** The courier's scan of an order's parcel. */
      const scanned = async (orderId: string, label: string) => {
        const [shipment] = await container
          .resolve<LogisticsModuleService>(LOGISTICS_MODULE)
          .listShipments({ order_id: orderId })
        const token = String(process.env.SHIPROCKET_WEBHOOK_TOKEN)
        await api.post("/webhooks/courier-events", await courierScan(shipment!.awb!, label), {
          headers: { "x-api-key": token },
        })
        await eventsHaveRun()
      }

      /** Has the operator let an account through the payment limits. */
      const letThrough = async (id: string) => {
        const group = { name: "No payment limits" }
        const { data } = await api.post("/admin/customer-groups", group, { headers: admin })
        await api.post(
          `/admin/customer-groups/${data.customer_group.id}/customers`,
          { add: [id] },
          { headers: admin }
        )
      }

      const close = (id: string) =>
        api.delete(`/admin/customers/${id}`, { headers: admin, validateStatus: () => true })

      /** The tables with a row that holds any of these words, in any column. */
      const tablesWith = async (words: readonly string[]): Promise<string[]> => {
        const { rows: tables } = await dbConnection.raw(
          "select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'"
        )
        const each = tables.map(
          ({ table_name }: { table_name: string }) =>
            `select '${table_name}' as name where exists (select 1 from "${table_name}" one where one::text ilike any(:words))`
        )
        const { rows } = await dbConnection.raw(each.join(" union all "), {
          words: words.map((word) => `%${word}%`),
        })
        return rows.map(({ name }: { name: string }) => name).sort()
      }
      const everythingOf = ({ email, first_name, last_name, phone, street }: Shopper) => [
        ...[email, first_name, last_name, phone, phone.slice(3), street],
      ]

      it("leaves no row with the shopper's details of an account that never ordered", async () => {
        const who = newShopper()
        const { as, id } = await open(who)
        await joinGoogle(who)
        await bagOf(as, who)
        expect(await tablesWith(everythingOf(who))).toEqual(
          expect.arrayContaining(["cart", "cart_address", "customer", "customer_address"])
        )

        const { status, data } = await close(id)

        expect({ status, data }).toEqual({
          status: 200,
          data: { id, object: "customer", deleted: true },
        })
        expect(await tablesWith(everythingOf(who))).toEqual([])
      })

      it("ends every session of the account at its next request, however it signed in", async () => {
        const who = newShopper()
        const { as, id } = await open(who)
        const withGoogle = await joinGoogle(who)
        const orderId = await ordered(await bagOf(as, who))
        const { cartId } = await bagOf(as, who)
        const asks = [
          "/store/customers/me",
          `/store/customers/me/orders/${orderId}`,
          `/store/customers/me/orders/${orderId}/invoice`,
          `/store/orders/${orderId}`,
          `/store/carts/${cartId}`,
          "/store/shipping-options?cart_id=" + cartId,
        ]
        const answers = async () => {
          const statuses: number[] = []
          for (const session of [as, withGoogle]) {
            for (const path of asks) {
              statuses.push(
                (await api.get(path, { ...session, validateStatus: () => true })).status
              )
            }
          }
          return new Set(statuses)
        }
        expect(await answers()).not.toContain(401)

        expect((await close(id)).status).toBe(200)

        expect(await answers()).toEqual(new Set([401]))
        const line = { variant_id: piece.variant_id, quantity: 1 }
        const added = await api.post(`/store/carts/${cartId}/line-items`, line, {
          ...as,
          validateStatus: () => true,
        })
        expect(added.status).toBe(401)
      })

      it("leaves an order with everything that is written of it, and Admin reads it as before", async () => {
        const who = newShopper()
        const { as, id } = await open(who)
        const orderId = await ordered(await bagOf(as, who))
        expect((await shipOrder(api, admin, orderId, { cod_confirmed: true })).status).toBe(200)
        await scanned(orderId, "PICKED UP")
        const before = await inAdmin(orderId)

        expect((await close(id)).status).toBe(200)

        expect(await inAdmin(orderId)).toEqual(before)
        expect(before.order).toMatchObject({
          email: who.email,
          customer_id: id,
          shipping_address: { ...addressOf(who), metadata: expect.anything() },
        })
        // The order, its parcel, its invoice and the copies of its emails. The trace that Medusa keeps of
        // the making of an order goes by itself after three days.
        expect(await tablesWith(everythingOf(who))).toEqual([
          ...["fulfillment_address", "notification", "order", "order_address", "tax_document"],
          "workflow_execution",
        ])
        const { rows } = await dbConnection.raw(
          'select distinct resource_type from notification where data::text ilike ? or "to" = ?',
          [`%${who.first_name}%`, who.email]
        )
        expect(rows.map((row: { resource_type: string }) => row.resource_type).sort()).toEqual([
          ...["fulfillment", "order"],
        ])
      })

      it("lets the same email register again, with nothing of the old account", async () => {
        const who = newShopper()
        const { as, id } = await open(who)
        await joinGoogle(who)
        const orderId = await ordered(await bagOf(as, who))
        const { cartId } = await bagOf(as, who)
        await letThrough(id)
        expect((await close(id)).status).toBe(200)

        const again = {
          headers: { ...storefront, ...(await accountHolder(api, storefront, who.email)) },
          validateStatus: () => true,
        }

        const { customer } = (await api.get("/store/customers/me", again)).data
        expect(customer).toMatchObject({ email: who.email, phone: null, addresses: [] })
        expect(customer.id).not.toBe(id)
        expect((await api.get("/store/customers/me/orders", again)).data.orders).toEqual([])
        expect((await api.get(`/store/customers/me/orders/${orderId}`, again)).status).toBe(404)
        expect((await api.get(`/store/carts/${cartId}`, again)).status).toBe(404)
        const { data: ways } = await api.get("/store/customers/me/sign-in-methods", again)
        expect(ways.sign_in_methods).toEqual({ google: false, password: true })
        const { data } = await api.get(`/admin/customers/${customer.id}?fields=groups.name`, {
          headers: admin,
        })
        expect(data.customer.groups).toEqual([])
      })

      it("is for Admin alone: no shopper closes an account, their own or another's, and nobody signed out", async () => {
        const { as, id } = await open(newShopper())
        const { as: another } = await open(newShopper())
        for (const headers of [{}, storefront, as.headers, another.headers]) {
          const asked = { headers, validateStatus: () => true }
          expect((await api.delete(`/admin/customers/${id}`, asked)).status).toBe(401)
        }
        expect((await api.get("/store/customers/me", as)).data.customer.addresses).toHaveLength(1)
        expect((await dbConnection.raw("select id from closed_account")).rows).toEqual([])
      })

      it("answers two presses at once alike, and a third one after them", async () => {
        const who = newShopper()
        const { as, id } = await open(who)
        await joinGoogle(who)
        await bagOf(as, who)

        const answers = await Promise.all([close(id), close(id)])

        expect(answers.map(({ status }) => status)).toEqual([200, 200])
        expect(await tablesWith(everythingOf(who))).toEqual([])
        expect((await close(id)).status).toBe(200)
        expect((await close("cus_01NOBODYHASTHISID")).status).toBe(404)
      })

      it("starts no payment for a press that was on its way as the account closed", async () => {
        const who = newShopper()
        const { as, id } = await open(who)
        const its = await bagOf(as, who)
        const lock = mailboxLock(mailboxKey(who.email))
        const locks = container.resolve(Modules.LOCKING)
        const acquire = locks.acquire.bind(locks)
        let closing: ReturnType<typeof close> | undefined
        // The press has read whose the bag is, and is about to be counted. The close comes in between, and
        // then waits for the bag, which the press has.
        const between = jest.spyOn(locks, "acquire").mockImplementation(async (keys, ...rest) => {
          if ([keys].flat().includes(lock)) {
            closing ??= close(id)
            await eventually(async () => {
              const { rows } = await dbConnection.raw("select customer_id from closed_account")
              return rows.length === 1
            })
          }
          return acquire(keys, ...rest)
        })

        const { data } = await press(its, "razorpay")
        between.mockRestore()

        expect(data.code).toBe("sign_in_required")
        expect((await closing)?.status).toBe(200)
        expect(await tablesWith(everythingOf(who))).toEqual([])
        expect(razorpay.asked).toEqual([])
      })

      it.each([
        ["the sign-ins", Modules.AUTH, "deleteAuthIdentities"],
        ["the bags", Modules.LOCKING, "execute"],
        ["the emails about the account", Modules.NOTIFICATION, "deleteNotifications"],
        ["the customer", Modules.CUSTOMER, "deleteCustomers"],
      ])("is finished by the next press when it stops at %s", async (_, module, method) => {
        const who = newShopper()
        const { as, id } = await open(who)
        await joinGoogle(who)
        await ordered(await bagOf(as, who))
        const { cartId } = await bagOf(as, who)
        const service = container.resolve(module) as unknown as Record<
          string,
          (...args: unknown[]) => unknown
        >
        const real = service[method]!.bind(service)
        const stop = jest.spyOn(service, method).mockImplementation((...args) => {
          if (method === "execute" && ![args[0]].flat().includes(cartId)) return real(...args)
          return Promise.reject(new Error("Connection terminated unexpectedly"))
        })
        expect((await close(id)).status).toBe(500)
        stop.mockRestore()

        // Admin still has the customer, for the next press.
        expect((await api.get(`/admin/customers/${id}`, { headers: admin })).status).toBe(200)
        expect((await close(id)).status).toBe(200)

        expect(await tablesWith(everythingOf(who))).toEqual([
          ...["notification", "order", "order_address", "workflow_execution"],
        ])
        const orders = await dbConnection.raw("select count(*)::int as count from closed_account")
        expect(orders.rows).toEqual([{ count: 1 }])
      })

      it("erases a guest's record, and the guests' records of the email that an account proved", async () => {
        const who = newShopper()
        const guest = async () => {
          const { data } = await api.post(
            "/store/carts",
            { region_id: regionId, email: who.email, shipping_address: addressOf(who) },
            { headers: storefront }
          )
          const { rows } = await dbConnection.raw("select customer_id from cart where id = ?", [
            data.cart.id,
          ])
          return rows[0].customer_id as string
        }
        const { id } = await open(who)
        const record = await guest()
        expect(record).not.toBe(id)

        expect((await close(record)).status).toBe(200)
        expect((await api.get(`/admin/customers/${id}`, { headers: admin })).status).toBe(200)
        await guest()
        expect((await close(id)).status).toBe(200)

        expect(await tablesWith(everythingOf(who))).toEqual([])
      })

      it("erases a sign-in with Google of the same email that nobody finished", async () => {
        const who = newShopper()
        const { id } = await open(who)
        await callbackOf(who)
        expect(await tablesWith([who.email])).toContain("provider_identity")

        expect((await close(id)).status).toBe(200)

        expect(await tablesWith(everythingOf(who))).toEqual([])
      })

      it("erases one that Google wrote with capitals, and leaves one whose email only looks the same", async () => {
        const who = newShopper()
        const email = who.email.replace(".", "_")
        const { id } = await open({ ...who, email })
        const [capitals, another] = [email.replace("r", "R"), email.replace("_", "x")]
        for (const one of [email, capitals, another]) await callbackOf({ ...who, email: one })

        expect((await close(id)).status).toBe(200)

        const { rows } = await dbConnection.raw(
          "select user_metadata ->> 'email' as email from provider_identity where provider = 'google'"
        )
        expect(rows).toEqual([{ email: another }])
      })

      it("ends a password link that waits in the inbox, also once the same email has registered again", async () => {
        const who = newShopper()
        const { id } = await open(who)
        const forgot = "/auth/customer/emailpass/reset-password"
        const from = { [CLIENT_IP_HEADER]: clientIp(), [TURNSTILE_TOKEN_HEADER]: "any" }
        await api.post(forgot, { identifier: who.email }, { headers: from })
        const link = {
          headers: { ...from, authorization: `Bearer ${await resetTokenIn(who.email)}` },
          validateStatus: () => true,
        }
        expect((await api.get(forgot, link)).data).toEqual({ link: "live" })

        expect((await close(id)).status).toBe(200)

        expect(await tablesWith(everythingOf(who))).toEqual([])
        const saved = { password: "brass-kettle-monsoon" }
        const answers = async () => [
          (await api.get(forgot, link)).status,
          (await api.post("/auth/customer/emailpass/update", saved, link)).status,
        ]
        expect(await answers()).toEqual([401, 401])
        await accountHolder(api, storefront, who.email)
        expect(await answers()).toEqual([401, 401])
      })

      it("leaves a sign-in that an Admin user has as well to that user, and ends the shopper's", async () => {
        const { as, id } = await open(newShopper())
        const auth = container.resolve(Modules.AUTH)
        const [signIn] = await auth.listAuthIdentities({ app_metadata: { customer_id: id } })
        const names = { customer_id: id, user_id: "user_01THEADMINUSERSOWN" }
        await auth.updateAuthIdentities({ id: signIn!.id, app_metadata: names })

        expect((await close(id)).status).toBe(200)

        const { app_metadata } = await auth.retrieveAuthIdentity(signIn!.id)
        expect(app_metadata).toEqual({ customer_id: null, user_id: names.user_id })
        const asked = await api.get("/store/customers/me", { ...as, validateStatus: () => true })
        expect(asked.status).toBe(401)
      })

      it("erases an account that Medusa's own Delete had only marked as deleted", async () => {
        const who = newShopper()
        const { as, id } = await open(who)
        await joinGoogle(who)
        await bagOf(as, who)
        await removeCustomerAccountWorkflow(container).run({ input: { customerId: id } })
        expect(await tablesWith(everythingOf(who))).toContain("customer")

        expect((await close(id)).status).toBe(200)

        expect(await tablesWith(everythingOf(who))).toEqual([])
      })

      it("erases such an account with the one that its email made since, and never the other way round", async () => {
        const who = newShopper()
        const marked = async () => {
          const { id } = await open(who)
          await removeCustomerAccountWorkflow(container).run({ input: { customerId: id } })
          return id
        }
        const [first, second] = [await marked(), await marked()]
        const { as, id } = await open(who)

        expect((await close(first)).status).toBe(200)
        expect((await api.get("/store/customers/me", as)).data.customer.id).toBe(id)
        const customers = async () => (await dbConnection.raw("select id from customer")).rows
        expect(await customers()).toEqual([{ id }])
        expect(second).not.toBe(id)

        await removeCustomerAccountWorkflow(container).run({ input: { customerId: id } })
        const newest = await open(who)
        expect((await close(newest.id)).status).toBe(200)

        expect(await tablesWith(everythingOf(who))).toEqual([])
        expect(await customers()).toEqual([])
      })

      it("is the one route of Medusa's that deletes a customer", () => {
        const routes = path.join(
          path.dirname(require.resolve("@medusajs/medusa/package.json")),
          "dist/api"
        )
        const deleting = globSync("**/route.js", { cwd: routes }).filter((file) =>
          /\b(removeCustomerAccountWorkflow|deleteCustomersWorkflow|(softD|d)eleteCustomers)\b/.test(
            readFileSync(path.join(routes, file), "utf8")
          )
        )
        expect(deleting).toEqual(["admin/customers/[id]/route.js"])
      })

      describe("leaves the payment limits of the mailbox as they are", () => {
        /** The same shopper with an account that they made since, under the same mailbox. */
        const back = async (who: Shopper) => {
          const email = who.email.replace("@", "+again@")
          return { headers: { ...storefront, ...(await accountHolder(api, storefront, email)) } }
        }
        const marks = async () => {
          const { rows } = await dbConnection.raw("select mailbox_mark from closed_account")
          return rows.map(({ mailbox_mark }: { mailbox_mark: string | null }) => mailbox_mark)
        }

        it("counts its cash orders on their way, until they have arrived", async () => {
          jest.replaceProperty(BUSINESS.pay_limits, "open_cash_orders", 3)
          const who = newShopper()
          const { as, id } = await open(who)
          const orders = [await ordered(await bagOf(as, who)), await ordered(await bagOf(as, who))]
          expect((await close(id)).status).toBe(200)

          // To another mobile number each, which has a limit of its own.
          const again = await back(who)
          const sentry = recordSentry()
          await ordered(await bagOf(again, newShopper()))
          const { customer } = (await api.get("/store/customers/me", again)).data
          const [told] = await sentry.reported(customer.id, "customer_id")
          await sentry.close()
          expect(told?.value).toContain(`count together: ${id} (closed), ${customer.id}`)
          const fourth = await press(await bagOf(again, newShopper()), "cod")
          expect(fourth.data.code).toBe("cash_orders_open")

          // What stays for it is a keyed hash, which nothing in the database can be matched to.
          expect(await marks()).toEqual([expect.stringMatching(/^[0-9a-f]{64}$/)])
          offset += 25 * HOUR
          await runFollowUpJob(container)
          expect(await marks()).toEqual([expect.any(String)])

          for (const [at, orderId] of orders.entries()) {
            expect((await shipOrder(api, admin, orderId, { cod_confirmed: true })).status).toBe(200)
            await scanned(orderId, at === 0 ? "DELIVERED" : "RTO DELIVERED")
          }
          expect((await press(await bagOf(again, newShopper()), "cod")).status).toBe(200)
          // The operator still hears of the parcel that came back, for 90 days.
          await runFollowUpJob(container)
          expect(await marks()).toEqual([expect.any(String)])
          offset += 91 * 24 * HOUR
          await runFollowUpJob(container)
          expect(await marks()).toEqual([null])
        })

        it("counts its payments of the day that went back for a changed bag", async () => {
          const who = newShopper()
          const { as, id } = await open(who)
          for (let at = 0; at < BUSINESS.pay_limits.payments_back_a_day; at += 1) {
            const { cartId, pay } = await placer.pressedPay([{ piece }], KOLKATA, as.headers)
            const line = { variant_id: piece.variant_id, quantity: 1 }
            await api.post(`/store/carts/${cartId}/line-items`, line, as)
            expect((await pay()).confirmed.refund_reason).toBe("bag_changed")
          }
          offset += 5 * MINUTE
          await reconcilePaymentAttempts(container)
          expect((await close(id)).status).toBe(200)

          const again = await back(who)
          expect((await press(await bagOf(again, who), "razorpay")).data.code).toBe(
            "payments_back_limit"
          )
          offset += 24 * HOUR
          expect((await press(await bagOf(again, who), "razorpay")).status).toBe(200)
          await runFollowUpJob(container)
          expect(await marks()).toEqual([null])
        })
      })

      describe("refuses in words, and deletes nothing", () => {
        const refusal = async (id: string): Promise<string> => {
          const { status, data } = await close(id)
          expect({ status, type: data.type }).toEqual({ status: 400, type: "not_allowed" })
          return data.message
        }
        const visit = () => reconcilePaymentAttempts(container)

        it("while a payment is open, until it is an order", async () => {
          const who = newShopper()
          const { as, id } = await open(who)
          const { started, pay } = await placer.pressedPay([{ piece }], KOLKATA, as.headers)

          expect(await refusal(id)).toBe(
            `Nothing was deleted. A payment of this shopper's is open or being checked, and can still become an order (attempt ${started.attempt_id}). Press Delete again once it is over, most often within 10 minutes.`
          )
          expect((await api.get("/store/customers/me", as)).data.customer.email).toBe(who.email)

          const { confirmed } = await pay()
          expect(confirmed.order).not.toBeNull()
          expect((await close(id)).status).toBe(200)
        })

        it("while the order that a payment made isn't there, which the store makes again", async () => {
          const { as, id } = await open(newShopper())
          const { order_id } = await placer.placedPrepaid([{ piece }], KOLKATA, as.headers)
          await eventsHaveRun()
          const gone = "update payment_attempt set order_id = 'order_gone' where order_id = ?"
          await dbConnection.raw(gone, [order_id])

          expect(await refusal(id)).toContain("is open or being checked")
        })

        it("while an unpaid one could still arrive, and one that comes after all goes back", async () => {
          const { as, id } = await open(newShopper())
          const { started } = await placer.pressedPay([{ piece }], KOLKATA, as.headers)
          offset += 11 * MINUTE

          expect(await refusal(id)).toMatch(
            /^Nothing was deleted\. This shopper started a payment that hasn't come and still could \(attempt pa_\w+\)\. The store looks out for it for a day, or until .+ on .+ when a try to pay failed\. Press Delete again after that\.$/
          )
          await visit()
          expect((await close(id)).status).toBe(400)
          offset += 25 * HOUR
          await visit()
          expect((await close(id)).status).toBe(200)

          razorpay.pay({ id: "pay_AfterClosing01", order_id: started.razorpay.order_id })
          offset += 50 * HOUR
          await visit()
          const [attempt] = await container
            .resolve<CheckoutModuleService>(CHECKOUT_MODULE)
            .listPaymentAttempts({ id: started.attempt_id })
          expect(attempt).toMatchObject({
            order_id: null,
            razorpay_payment_id: "pay_AfterClosing01",
          })
          expect(REFUND_ATTEMPT_STATUSES).toContain(attempt!.status)
          expect(razorpay.refundsOf(started.razorpay.order_id)).toMatchObject([
            { payment_id: "pay_AfterClosing01", amount: started.amount_paise },
          ])
        })

        it("while one that made no order is going back", async () => {
          const { as, id } = await open(newShopper())
          const { cartId, started, pay } = await placer.pressedPay([{ piece }], KOLKATA, as.headers)
          const line = { variant_id: piece.variant_id, quantity: 1 }
          await api.post(`/store/carts/${cartId}/line-items`, line, as)
          razorpay.refundMode(started.razorpay.order_id, "working")
          expect((await pay()).confirmed.refund_reason).toBe("bag_changed")

          expect(await refusal(id)).toBe(
            `Nothing was deleted. A payment of this shopper's that made no order is on its way back to them (attempt ${started.attempt_id}). Press Delete again once it has arrived: Razorpay takes 5 to 7 working days.`
          )
          razorpay.refundMode(started.razorpay.order_id, "processed")
          offset += 5 * MINUTE
          await visit()
          expect((await close(id)).status).toBe(200)
        })
      })

      describe("sends the emails of an order that is on its way", () => {
        it("to the address that the order holds, and records its cash as it arrives", async () => {
          const who = newShopper()
          const { as, id } = await open(who)
          const orderId = await ordered(await bagOf(as, who))
          expect((await close(id)).status).toBe(200)

          expect((await shipOrder(api, admin, orderId, { cod_confirmed: true })).status).toBe(200)
          await scanned(orderId, "PICKED UP")
          const [shipped] = await sentWith(who.email, "order-shipped")
          const link = orderLinkTokenIn(shipped?.text ?? null)
          const opened = await api.get(`/store/order-links/${link}`, { headers: storefront })
          expect(opened.data).toMatchObject({ stage: "shipped", email: who.email })

          await scanned(orderId, "DELIVERED")
          expect(await recordedCaptures(container, orderId)).toHaveLength(1)
        })

        it("when it is cancelled or refunded", async () => {
          const who = newShopper()
          const { as, id } = await open(who)
          const [cancelled, refunded] = [
            await placer.placedPrepaid([{ piece }], KOLKATA, as.headers),
            await placer.placedPrepaid([{ piece }], KOLKATA, as.headers),
          ]
          await eventsHaveRun()
          expect((await close(id)).status).toBe(200)

          await api.post(`/admin/orders/${cancelled.order_id}/cancel`, {}, { headers: admin })
          const { data } = await api.get(
            `/admin/orders/${refunded.order_id}?fields=payment_collections.payments.id`,
            { headers: admin }
          )
          const paymentId = data.order.payment_collections[0].payments[0].id
          const body = { amount: 100, note: "goodwill" }
          await api.post(`/admin/payments/${paymentId}/refund`, body, { headers: admin })
          await eventsHaveRun()

          expect(await sentWith(who.email, "order-cancelled")).toHaveLength(1)
          expect(await sentWith(who.email, "refund-initiated")).toHaveLength(1)
        })

        it("by the follow-up job, when the event of one was lost", async () => {
          const who = newShopper()
          const { as, id } = await open(who)
          const orderId = await ordered(await bagOf(as, who))
          expect((await close(id)).status).toBe(200)
          const restore = loseEvents(container, FulfillmentWorkflowEvents.SHIPMENT_CREATED)
          await shipOrder(api, admin, orderId, { cod_confirmed: true })
          await scanned(orderId, "PICKED UP")
          restore()
          expect(await sentWith(who.email, "order-shipped")).toEqual([])
          offset += 20 * MINUTE

          await runFollowUpJob(container)

          expect(await sentWith(who.email, "order-shipped")).toHaveLength(1)
        })

        it("never to an address that a request gave its bag, and to the one that the operator gave it", async () => {
          const [who, stranger, corrected] = [newShopper(), newShopper(), newShopper()]
          const { as, id } = await open(who)
          const bag = await bagOf(as, who)
          await api.post(`/store/carts/${bag.cartId}`, { email: stranger.email }, as)
          const misdirected = await ordered(bag)
          const changed = await ordered(await bagOf(as, who))
          const { email } = corrected
          await api.post(`/admin/orders/${changed}`, { email }, { headers: admin })
          expect((await close(id)).status).toBe(200)

          for (const orderId of [misdirected, changed]) {
            await api.post(`/admin/orders/${orderId}/cancel`, {}, { headers: admin })
          }
          await eventsHaveRun()

          const told = [who, stranger, corrected].map((one) =>
            sentWith(one.email, "order-cancelled")
          )
          expect((await Promise.all(told)).map(({ length }) => length)).toEqual([1, 0, 1])
        })
      })
    })
  },
})
