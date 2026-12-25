import { randomUUID } from "node:crypto"

import {
  BUSINESS,
  CLIENT_IP_HEADER,
  OnlinePaymentResponse,
  TURNSTILE_TOKEN_HEADER,
  customerMessage,
  toPaise,
  type PaymentProvider,
} from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { overrideClock } from "../../src/lib/clock"
import { LOGISTICS_MODULE } from "../../src/modules/logistics"
import type LogisticsModuleService from "../../src/modules/logistics/service"
import { setupStore } from "../../src/scripts/setup-store"
import { signInOperator } from "../helpers/admin"
import { catalogFixture, createPiece, type CreatedPiece } from "../helpers/catalog"
import { eventsHaveRun } from "../helpers/events"
import { orderPlacer, shipOrder, type OrderPlacer } from "../helpers/orders"
import { standInRazorpay } from "../helpers/razorpay"
import { recordSentry } from "../helpers/sentry"
import { courierScan, standInShiprocket } from "../helpers/shiprocket"
import { accountHolder, clientIp } from "../helpers/shopper"
import { PASSING_TOKEN } from "../helpers/turnstile"

jest.setTimeout(300_000)

// Whose the payment limits are (ADR 0210), on the booted backend with its real routes: every account
// whose own email reaches one mailbox counts together, and each other rule of the checkout stays the
// account's. What each limit does at its number is pay-limits.spec.ts's.

const KOLKATA = "700029"
const MINUTE = 60_000

const razorpay = standInRazorpay()
standInShiprocket()

type Headers = Record<string, string>
type Bag = Awaited<ReturnType<OrderPlacer["deliveredBag"]>>

medusaIntegrationTestRunner({
  moduleName: "mailbox-limits",
  testSuite: ({ api, getContainer }) => {
    describe("the payment limits of one mailbox", () => {
      let container: MedusaContainer
      let storefront: Headers
      let admin: Headers
      let placer: OrderPlacer
      let piece: CreatedPiece
      let sentry: ReturnType<typeof recordSentry>
      let restoreClock: () => void = () => {}
      let offset = 0

      const advance = (minutes: number) => {
        offset += minutes * MINUTE
      }

      const account = async (email: string): Promise<Headers> =>
        accountHolder(api, storefront, email)
      const customerOf = async (owner: Headers): Promise<string> => {
        const headers = { ...storefront, ...owner }
        return (await api.get("/store/customers/me", { headers })).data.customer.id
      }
      /** A name before the @ that no other case has. */
      const newName = () => `asha${randomUUID().slice(0, 8)}`

      /** A bag of one ₹299 piece, delivered to a mobile number of its own. */
      const bag = (owner: Headers) => placer.deliveredBag([{ piece }], KOLKATA, owner)

      /** Pay, or Place order, pressed for a bag: the answer, whatever it is. */
      const press = ({ cartId, as, total }: Bag, provider: PaymentProvider = "razorpay") =>
        api.post(
          `/store/carts/${cartId}/payment-attempts`,
          { provider, total_paise: toPaise(total) },
          {
            headers: {
              ...as.headers,
              [CLIENT_IP_HEADER]: clientIp(),
              [TURNSTILE_TOKEN_HEADER]: PASSING_TOKEN,
            },
            validateStatus: () => true,
          }
        )

      /** What came of a press: the refusal's code, or null for one that went through. */
      const refused = async (...pressed: Parameters<typeof press>): Promise<string | null> => {
        const { status, data } = await press(...pressed)
        return status === 200 ? null : data.code
      }
      /** A cash order of the account: its id. */
      const cashOrder = async (owner: Headers): Promise<string> => {
        const { status, data } = await press(await bag(owner), "cod")
        if (status !== 200) throw new Error(`Place order answered ${status}: ${data.message}`)
        return data.order.id
      }

      /** Why the checkout says that paying online is closed to the account, before a press. */
      const onlineReason = async (owner: Headers) => {
        const headers = { ...storefront, ...owner }
        const { data } = await api.get("/store/customers/me/online-payment", { headers })
        return OnlinePaymentResponse.parse(data).closed?.reason ?? null
      }

      /** What the checkout says of cash on delivery for a bag, before a press. */
      const cashReason = async ({ cartId, as }: Bag) => {
        const headers = { ...as.headers, [CLIENT_IP_HEADER]: clientIp() }
        const path = `/store/pincodes/${KOLKATA}?mode=prepaid&cart_id=${cartId}`
        return (await api.get(path, { headers })).data.cod_reason
      }

      beforeAll(async () => {
        container = getContainer()
        restoreClock = overrideClock(() => new Date(Date.now() + offset))
        const { publishableKey } = await setupStore(container)
        storefront = { "x-publishable-api-key": String(publishableKey) }
        admin = await signInOperator(container, api)
        const { data: regions } = await container
          .resolve(ContainerRegistrationKeys.QUERY)
          .graph({ entity: "region", fields: ["id"] })
        const { open_cash_orders } = BUSINESS.pay_limits
        placer = orderPlacer({ api, headers: storefront, regionId: regions[0]!.id, razorpay })
        // The placer puts the limit on cash orders out of the way, and these cases are of that limit.
        jest.replaceProperty(BUSINESS.pay_limits, "open_cash_orders", open_cash_orders)
        const fixture = await catalogFixture(container)
        piece = await createPiece(container, fixture, {
          ...{ handle: "mailbox-diary", title: "Kantha Diary", sku: "KANTHA-DIA-001", price: 299 },
          ...{ stocked: 400 },
        })
      })

      beforeEach(() => {
        sentry = recordSentry()
      })
      afterEach(async () => {
        await eventsHaveRun()
        await sentry.close()
      })
      afterAll(() => restoreClock())

      describe("on cash orders on their way", () => {
        it("are three for five accounts of one mailbox, and the checkout says so before the press", async () => {
          const name = newName()
          const reasons: (string | null)[] = []
          const answers: number[] = []
          for (const email of [
            `${name}@gmail.com`,
            `${name}+saree@gmail.com`,
            `asha.${name.slice(4)}@gmail.com`,
            `${name}@googlemail.com`,
            `asha.${name.slice(4)}+gift@googlemail.com`,
          ]) {
            const its = await bag(await account(email))
            reasons.push(await cashReason(its))
            const { status, data } = await press(its, "cod")
            answers.push(status)
            if (status !== 200) {
              expect(data).toMatchObject({
                code: "cash_orders_open",
                message: customerMessage("cash_orders_open"),
              })
            }
          }

          expect(answers).toEqual([200, 200, 200, 422, 422])
          expect(reasons).toEqual([null, null, null, "cash_orders_open", "cash_orders_open"])
        })

        it("leave the last place to one of two accounts that press at the same moment", async () => {
          const name = newName()
          const accounts = [
            await account(`${name}@example.com`),
            await account(`${name}+gift@example.com`),
          ]
          for (const owner of accounts) await cashOrder(owner)
          const bags = [await bag(accounts[0]!), await bag(accounts[1]!)]

          const answers = await Promise.all(bags.map((its) => refused(its, "cod")))

          expect(answers.sort()).toEqual(["cash_orders_open", null])
        })

        it("never count two mailboxes together, though only a dot or the domain tells them apart", async () => {
          const name = newName()
          const full = await account(`${name}.sen@example.com`)
          for (let at = 0; at < 3; at += 1) await cashOrder(full)

          for (const email of [`${name}sen@example.com`, `${name}.sen@gmail.com`]) {
            const its = await bag(await account(email))
            expect(await cashReason(its)).toBeNull()
            expect(await refused(its, "cod")).toBeNull()
          }
        })

        it("go by the account's own email, whatever email the bag and its order have", async () => {
          const [mine, theirs] = [`${newName()}@example.com`, `${newName()}@example.com`]
          const owner = await account(mine)
          /** A bag that was given an email other than its account's. */
          const bagFor = async (of: Headers, email: string) => {
            const its = await bag(of)
            const { data } = await api.post(`/store/carts/${its.cartId}`, { email }, its.as)
            expect(data.cart.email).toBe(email)
            return its
          }
          for (let at = 0; at < 3; at += 1) {
            expect(await refused(await bagFor(owner, theirs), "cod")).toBeNull()
          }

          expect(await refused(await bagFor(owner, theirs), "cod")).toBe("cash_orders_open")
          const neighbour = await account(theirs)
          expect(await refused(await bagFor(neighbour, mine), "cod")).toBeNull()
        })
      })

      describe("on paying online", () => {
        it("are six unpaid holds a day for its accounts together, while the hour's three and one hold at a time stay each account's own", async () => {
          const name = newName()
          const [one, two, three] = [
            await account(`${name}@example.com`),
            await account(`${name}+a@example.com`),
            await account(`${name}+b@example.com`),
          ]
          const bags = [await bag(one!), await bag(two!)]
          for (let turn = 0; turn < 3; turn += 1) {
            expect(await onlineReason(three!)).toBeNull()
            expect(await Promise.all(bags.map((its) => refused(its)))).toEqual([null, null])
            // Each account's own payment runs, which the next press of its own answers.
            expect([await onlineReason(one!), await onlineReason(two!)]).toEqual([null, null])
            advance(turn < 2 ? 11 : 0)
          }

          expect(await onlineReason(three!)).toBe("unpaid_limit")
          const its = await bag(three!)
          const { status, headers, data } = await press(its)
          expect({ status, data }).toMatchObject({
            ...{ status: 429, data: { code: "unpaid_limit" } },
          })
          expect(data.message).toBe(customerMessage("unpaid_limit"))
          // The first two holds of the six started 22 minutes ago.
          const wait = (24 * 60 - 22) * 60
          expect(Math.abs(Number(headers["retry-after"]) - wait)).toBeLessThan(60)
          expect(await refused(its, "cod")).toBeNull()

          advance(24 * 60)
          expect(await onlineReason(three!)).toBeNull()
          expect(await refused(await bag(three!))).toBeNull()
        })

        it("are three payments a day that went back for a changed bag, whichever of its accounts paid", async () => {
          const name = newName()
          const accounts = [
            await account(`${name}@example.com`),
            await account(`${name}+a@example.com`),
          ]
          /** A payment that goes back because its bag got one more piece while the shopper paid. */
          const paidForAChangedBag = async (owner: Headers) => {
            const { cartId, as, pay } = await placer.pressedPay([{ piece }], KOLKATA, owner)
            const line = { variant_id: piece.variant_id, quantity: 1 }
            await api.post(`/store/carts/${cartId}/line-items`, line, as)
            expect((await pay()).confirmed.refund_reason).toBe("bag_changed")
          }
          await paidForAChangedBag(accounts[0]!)
          await paidForAChangedBag(accounts[1]!)
          expect(await onlineReason(accounts[0]!)).toBeNull()
          await paidForAChangedBag(accounts[0]!)

          expect(await onlineReason(accounts[1]!)).toBe("payments_back_limit")
          expect(await refused(await bag(accounts[1]!))).toBe("payments_back_limit")
        })
      })

      describe("and an account that the operator let through", () => {
        it("let that account pass and no other of its mailbox", async () => {
          const name = newName()
          const [through, other] = [
            await account(`${name}@example.com`),
            await account(`${name}+a@example.com`),
          ]
          const created = await api.post(
            "/admin/customer-groups",
            { name: "No payment limits" },
            { headers: admin }
          )
          await api.post(
            `/admin/customer-groups/${created.data.customer_group.id}/customers`,
            { add: [await customerOf(through!)] },
            { headers: admin }
          )
          for (let at = 0; at < 3; at += 1) await cashOrder(through!)

          const its = await bag(other!)
          expect(await cashReason(its)).toBe("cash_orders_open")
          expect(await refused(its, "cod")).toBe("cash_orders_open")
          const next = await bag(through!)
          expect(await cashReason(next)).toBeNull()
          expect(await refused(next, "cod")).toBeNull()
        })
      })

      describe("as the operator hears of them", () => {
        /** What the operator read of the accounts: each account's reports, in its place. */
        const read = async (accounts: readonly Headers[]) => {
          const told: (string | undefined)[][] = []
          for (const owner of accounts) {
            const reports = await sentry.reported(await customerOf(owner), "customer_id")
            told.push(reports.map(({ value }) => value))
          }
          return told
        }
        const mailboxOfTwo = async () => {
          const name = newName()
          const accounts = [
            await account(`${name}@example.com`),
            await account(`${name}+a@example.com`),
          ]
          const ids = [await customerOf(accounts[0]!), await customerOf(accounts[1]!)]
          return { accounts, ids: ids.sort().join(", ") }
        }

        it("are told once a day, with the accounts that count together", async () => {
          const { accounts, ids } = await mailboxOfTwo()
          await cashOrder(accounts[0]!)
          await cashOrder(accounts[1]!)
          expect(await read(accounts)).toEqual([[], []])
          await cashOrder(accounts[0]!)
          expect(await refused(await bag(accounts[1]!), "cod")).toBe("cash_orders_open")

          expect(await read(accounts)).toEqual([
            [
              `An account, or its mobile number, has as many cash orders on their way as it can. No cash parcels of theirs came back to the warehouse in the last 90 days. These accounts of one mailbox count together: ${ids}`,
            ],
            [],
          ])
        })

        it("have the cash parcels that came back of each account", async () => {
          const { accounts, ids } = await mailboxOfTwo()
          const [one, two] = accounts
          for (const owner of [one!, two!, two!]) {
            const orderId = await cashOrder(owner)
            expect((await shipOrder(api, admin, orderId, { cod_confirmed: true })).status).toBe(200)
            const [row] = await container
              .resolve<LogisticsModuleService>(LOGISTICS_MODULE)
              .listShipments({ order_id: orderId })
            const body = await courierScan(row!.awb!, "RTO DELIVERED")
            const token = String(process.env.SHIPROCKET_WEBHOOK_TOKEN)
            await api.post("/webhooks/courier-events", body, { headers: { "x-api-key": token } })
            await eventsHaveRun()
          }

          await cashOrder(one!)

          expect(await read(accounts)).toEqual([
            [
              `An account, or its mobile number, orders in cash again. 3 cash parcels of theirs came back to the warehouse in the last 90 days. These accounts of one mailbox count together: ${ids}`,
            ],
            [],
          ])
        })
      })
    })
  },
})
