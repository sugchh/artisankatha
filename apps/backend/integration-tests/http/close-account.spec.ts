import { randomUUID } from "node:crypto"

import { CLIENT_IP_HEADER, TURNSTILE_TOKEN_HEADER, toPaise } from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, FulfillmentWorkflowEvents } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { overrideClock } from "../../src/lib/clock"
import { runFollowUpJob } from "../../src/lib/finish-follow-ups"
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
import { orderLinkTokenIn, sentWith } from "../helpers/ses"
import { courierScan, standInShiprocket } from "../helpers/shiprocket"
import { accountHolder, clientIp } from "../helpers/shopper"

jest.setTimeout(300_000)

// Closing an account (ADR 0215), on the booted backend with its real routes: Admin's Delete on a customer
// erases who the shopper is, ends every session, and leaves each order with all that it needs.

const KOLKATA = "700029"
const MINUTE = 60_000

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

      /** Signs in with Google under the account's email, which joins the account: that sign-in's token. */
      const joinGoogle = async ({ email }: Shopper) => {
        const { data: started } = await api.post(
          "/auth/customer/google",
          {},
          { headers: storefront }
        )
        const state = new URL(started.location).searchParams.get("state")
        const code = googleCode(googleAccount({ email }))
        const callback = `/auth/customer/google/callback?code=${code}&state=${state}`
        const { data } = await api.post(callback, {}, { headers: storefront })
        const registration = { authorization: `Bearer ${data.token}` }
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
        await eventsHaveRun()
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

        it("when it is cancelled, refunded or taken back", async () => {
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

          const told = [who, stranger, corrected].map((one) => sentWith(one.email, "order-cancelled"))
          expect((await Promise.all(told)).map(({ length }) => length)).toEqual([1, 0, 1])
        })
      })
    })
  },
})
