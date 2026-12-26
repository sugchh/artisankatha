import { randomInt } from "node:crypto"

import {
  CLIENT_IP_HEADER,
  OnlinePaymentResponse,
  TURNSTILE_TOKEN_HEADER,
  customerMessage,
  toPaise,
  type PaymentProvider,
} from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { overrideClock } from "../../src/lib/clock"
import { reconcilePaymentAttempts } from "../../src/lib/reconcile-attempts"
import { CHECKOUT_MODULE } from "../../src/modules/checkout"
import type CheckoutModuleService from "../../src/modules/checkout/service"
import { LOGISTICS_MODULE } from "../../src/modules/logistics"
import type LogisticsModuleService from "../../src/modules/logistics/service"
import { setupStore } from "../../src/scripts/setup-store"
import { settlePaymentAttemptWorkflow } from "../../src/workflows/checkout/settle-payment-attempt"
import { startPaymentAttemptWorkflow } from "../../src/workflows/checkout/start-payment-attempt"
import { checkoutAddress } from "../helpers/address"
import { signInOperator } from "../helpers/admin"
import {
  catalogFixture,
  createPiece,
  type CatalogFixture,
  type CreatedPiece,
} from "../helpers/catalog"
import { eventsHaveRun } from "../helpers/events"
import { standInRazorpay } from "../helpers/razorpay"
import { shipOrder } from "../helpers/orders"
import { recordSentry } from "../helpers/sentry"
import { courierScan, standInShiprocket } from "../helpers/shiprocket"
import { accountHolder, clientIp } from "../helpers/shopper"
import { PASSING_TOKEN } from "../helpers/turnstile"

jest.setTimeout(300_000)

// The three limits on what one account can hold, order in cash and have sent back (ADR 0195), on the
// booted backend with its real routes: each is refused at the press that passes it, before anything is
// held or asked of Razorpay, with the other way to pay still open; the checkout can read that paying
// online is closed, and until when; and the operator hears of an account at its limit once a day.

const MINUTE = 60_000
const HOUR = 60 * MINUTE

const razorpay = standInRazorpay()
standInShiprocket()

type Headers = Record<string, string>
type Answer = Readonly<{ status: number; headers: Record<string, unknown>; data: any }>
type Line = Readonly<{ piece: CreatedPiece; quantity?: number }>
type BagOptions = Readonly<{ lines?: readonly Line[]; phone?: string }>

/** An Indian mobile number of nobody else's in these cases. */
const newPhone = () => `+919${randomInt(100_000_000, 999_999_999)}`

medusaIntegrationTestRunner({
  moduleName: "pay-limits",
  testSuite: ({ api, getContainer, dbConnection }) => {
    describe("the limits on one account", () => {
      let container: MedusaContainer
      let checkout: CheckoutModuleService
      let storefront: Headers
      let admin: Headers
      let regionId: string
      let piece: CreatedPiece
      let other: CreatedPiece
      let fixture: CatalogFixture
      let sentry: ReturnType<typeof recordSentry>
      let errors: jest.SpyInstance
      let restoreClock: () => void = () => {}
      let offset = 0

      const advance = (ms: number) => {
        offset += ms
      }
      const query = () => container.resolve(ContainerRegistrationKeys.QUERY)
      const newAccount = async (): Promise<Headers> => ({
        ...storefront,
        ...(await accountHolder(api, storefront)),
      })
      const customerOf = async (headers: Headers): Promise<string> =>
        (await api.get("/store/customers/me", { headers })).data.customer.id

      /** A bag ready to pay for, one ₹299 piece unless a case says more: its id. */
      async function bag(headers: Headers, { lines = [{ piece }], phone }: BagOptions = {}) {
        const items = lines.map((line) => ({
          variant_id: line.piece.variant_id,
          quantity: line.quantity ?? 1,
        }))
        const opened = await api.post("/store/carts", { region_id: regionId, items }, { headers })
        const cart: string = opened.data.cart.id
        const shipping_address = checkoutAddress({ phone: phone ?? newPhone() })
        await api.post(`/store/carts/${cart}`, { shipping_address }, { headers })
        const listed = await api.get(`/store/shipping-options?cart_id=${cart}`, { headers })
        const method = { option_id: listed.data.shipping_options[0].id }
        await api.post(`/store/carts/${cart}/shipping-methods`, method, { headers })
        return cart
      }

      /** Pay, or Place order, pressed for a bag as it stands: the answer, whatever it is. */
      async function press(
        cart: string,
        headers: Headers,
        provider: PaymentProvider = "razorpay"
      ): Promise<Answer> {
        const { data } = await api.get(`/store/carts/${cart}?fields=total`, { headers })
        const body = { provider, total_paise: toPaise(Number(data.cart.total)) }
        const from = { [CLIENT_IP_HEADER]: clientIp(), [TURNSTILE_TOKEN_HEADER]: PASSING_TOKEN }
        return api.post(`/store/carts/${cart}/payment-attempts`, body, {
          headers: { ...headers, ...from },
          validateStatus: () => true,
        })
      }
      const pressed = async (cart: string, headers: Headers, provider?: PaymentProvider) => {
        const { status, data } = await press(cart, headers, provider)
        if (status !== 200) throw new Error(`The press answered ${status}: ${data?.message}`)
        return data
      }
      const confirmed = async (attemptId: string, headers: Headers) =>
        (await api.post(`/store/payment-attempts/${attemptId}/confirm`, {}, { headers })).data

      /** A cash order of the account: its id. */
      const cashOrder = async (headers: Headers, phone?: string): Promise<string> =>
        (await pressed(await bag(headers, { phone }), headers, "cod")).order.id

      /** So many holds that nobody pays, one after the other, 21 minutes apart. */
      async function leaveUnpaid(count: number, headers: Headers): Promise<void> {
        for (let at = 0; at < count; at += 1) {
          await pressed(await bag(headers), headers)
          advance(21 * MINUTE)
        }
      }

      /** A payment that goes back because its bag got one more piece while the shopper paid. */
      async function paidForAChangedBag(headers: Headers): Promise<void> {
        const cart = await bag(headers)
        const { attempt_id, razorpay: handoff } = await pressed(cart, headers)
        const line = { variant_id: other.variant_id, quantity: 1 }
        await api.post(`/store/carts/${cart}/line-items`, line, { headers })
        razorpay.pay({ order_id: handoff.order_id })
        const answer = await confirmed(attempt_id, headers)
        expect(answer).toMatchObject({ status: "refund_pending", refund_reason: "bag_changed" })
      }

      /** A piece of which there is one, new for each case. */
      let ones = 0
      const onlyOne = () => {
        ones += 1
        return createPiece(container, fixture, {
          ...{ handle: `limit-one-${ones}`, title: `Kantha Stole ${ones}`, price: 299 },
          ...{ sku: `KANTHA-STO-${String(ones).padStart(3, "0")}`, stocked: 1 },
        })
      }
      /** The operator gives a piece another price in Admin. */
      const priced = ({ product_id, variant_id }: CreatedPiece, amount: number) =>
        api.post(
          `/admin/products/${product_id}/variants/${variant_id}`,
          { prices: [{ currency_code: "inr", amount }] },
          { headers: admin }
        )
      /** Pay pressed at the store's own time, which the database, whose clock isn't moved, stamps wrong. */
      const pressedNow = async (cart: string, headers: Headers) => {
        const answer = await pressed(cart, headers)
        await dbConnection.raw(`update payment_attempt set created_at = ? where id = ?`, [
          ...[new Date(Date.now() + offset), answer.attempt_id],
        ])
        return answer
      }

      /** What the checkout reads of paying online for the account. */
      const onlinePaymentOf = async (headers: Headers) =>
        OnlinePaymentResponse.parse(
          (await api.get("/store/customers/me/online-payment", { headers })).data
        ).closed

      /** What a press of Pay would be refused for, which the press reads to say from when. */
      const pressClosedOf = async (headers: Headers) =>
        OnlinePaymentResponse.parse(
          (await api.get("/store/customers/me/online-payment", { headers })).data
        ).press

      /** The account's payment that is open, with the end of its hold, which a refused press names. */
      const openPaymentOf = async (headers: Headers) =>
        OnlinePaymentResponse.parse(
          (await api.get("/store/customers/me/online-payment", { headers })).data
        ).open_payment

      const cashAtCheckout = async (cart: string, headers: Headers) => {
        const path = `/store/pincodes/700029?mode=prepaid&cart_id=${cart}`
        const { data } = await api.get(path, {
          headers: { ...headers, [CLIENT_IP_HEADER]: clientIp() },
        })
        return { cod_available: data.cod_available, cod_reason: data.cod_reason }
      }

      const askedForAnOrder = () =>
        razorpay.asked.filter(({ call }) => call === "POST /orders").length
      const attemptsOf = (cart: string) => checkout.listPaymentAttempts({ cart_id: cart })
      /** What the operator heard of the account's limits. */
      const told = async (headers: Headers) =>
        (await sentry.reported(await customerOf(headers), "customer_id")).map(({ label }) => label)
      const kindsTold = async (headers: Headers) => {
        const id = await customerOf(headers)
        return errors.mock.calls
          .map(([line]) => String(line))
          .filter((line) => line.startsWith("limit_reached ") && line.includes(id))
          .map((line) => /kind=(\w+)/.exec(line)?.[1])
      }

      beforeAll(async () => {
        container = getContainer()
        checkout = container.resolve<CheckoutModuleService>(CHECKOUT_MODULE)
        restoreClock = overrideClock(() => new Date(Date.now() + offset))
        errors = jest.spyOn(container.resolve(ContainerRegistrationKeys.LOGGER), "error")
        const { publishableKey } = await setupStore(container)
        storefront = { "x-publishable-api-key": String(publishableKey) }
        admin = await signInOperator(container, api)
        const { data } = await query().graph({ entity: "region", fields: ["id"] })
        regionId = data[0]!.id
        fixture = await catalogFixture(container)
        const stocked = { stocked: 400 }
        piece = await createPiece(container, fixture, {
          ...{ handle: "limit-diary", title: "Kantha Diary", sku: "KANTHA-DIA-001", price: 299 },
          ...stocked,
        })
        other = await createPiece(container, fixture, {
          ...{ handle: "limit-cover", title: "Kantha Cover", sku: "KANTHA-CUS-001", price: 199 },
          ...stocked,
        })
      })

      beforeEach(() => {
        errors.mockClear()
        // A client of its own for each case: one sends 12 reports of a kind in an hour and no more.
        sentry = recordSentry()
      })
      afterEach(async () => {
        await eventsHaveRun()
        await sentry.close()
      })
      afterAll(() => {
        restoreClock()
        errors.mockRestore()
      })

      describe("the pieces of an order paid online", () => {
        it("are ten at the most: eleven hold nothing and ask Razorpay nothing, and can be ordered in cash", async () => {
          const headers = await newAccount()
          const ten = [
            { piece, quantity: 6 },
            { piece: other, quantity: 4 },
          ]
          const cart = await bag(headers, { lines: ten })
          const line = { variant_id: other.variant_id, quantity: 1 }
          await api.post(`/store/carts/${cart}/line-items`, line, { headers })
          const orders = askedForAnOrder()

          const refused = await press(cart, headers)

          expect(refused).toMatchObject({
            status: 422,
            data: { code: "too_many_pieces", message: customerMessage("too_many_pieces") },
          })
          expect(await attemptsOf(cart)).toEqual([])
          expect(askedForAnOrder()).toBe(orders)
          expect((await press(cart, headers, "cod")).data.order).toBeTruthy()
          expect((await press(await bag(headers, { lines: ten }), headers)).status).toBe(200)
        })
      })

      describe("the holds of a day that nobody paid for", () => {
        it("are six at the most: the seventh waits until the first is a day old, and cash goes on", async () => {
          const headers = await newAccount()
          await leaveUnpaid(5, headers)
          expect(await onlinePaymentOf(headers)).toBeNull()
          expect(await told(headers)).toEqual([])
          await leaveUnpaid(1, headers)

          const cart = await bag(headers)
          const orders = askedForAnOrder()
          const refused = await press(cart, headers)

          expect(refused).toMatchObject({
            status: 429,
            data: { code: "unpaid_limit", message: customerMessage("unpaid_limit") },
          })
          // The first of the six started 6 × 21 minutes ago.
          const wait = (24 * 60 - 126) * 60
          expect(Math.abs(Number(refused.headers["retry-after"]) - wait)).toBeLessThan(60)
          expect(await attemptsOf(cart)).toEqual([])
          expect(askedForAnOrder()).toBe(orders)
          const closed = (await onlinePaymentOf(headers))!
          expect(closed.reason).toBe("unpaid_limit")
          const opens = Date.parse(closed.opens_at) - (Date.now() + offset)
          expect(Math.abs(opens / 1000 - wait)).toBeLessThan(60)

          // Another account isn't touched, and this one still orders in cash.
          const neighbour = await newAccount()
          expect((await press(await bag(neighbour), neighbour)).status).toBe(200)
          expect((await press(cart, headers, "cod")).data.order).toBeTruthy()

          advance(wait * 1000 + MINUTE)
          expect(await onlinePaymentOf(headers)).toBeNull()
          expect((await press(await bag(headers), headers)).status).toBe(200)
        })

        it("keep the ones whose payment came once another bag held the piece, so that two bags can't take turns", async () => {
          const headers = await newAccount()
          const one = await onlyOne()
          const bags = [
            await bag(headers, { lines: [{ piece: one }] }),
            await bag(headers, { lines: [{ piece: one }] }),
          ]
          let earlier: { attempt_id: string; razorpay: { order_id: string } } | null = null
          const answers: string[] = []
          for (let turn = 0; turn < 8; turn += 1) {
            const answer = await press(bags[turn % 2]!, headers)
            if (answer.status !== 200) {
              answers.push(answer.data.code)
              break
            }
            if (earlier) {
              razorpay.pay({ order_id: earlier.razorpay.order_id, id: `pay_Turn${turn}0000000001` })
              const { status, refund_reason } = await confirmed(earlier.attempt_id, headers)
              answers.push(`${status} ${refund_reason}`)
            }
            earlier = answer.data
            // The hour's three stand beside the day's six.
            advance(21 * MINUTE)
          }

          const back = "refund_pending unavailable"
          expect(answers).toEqual([back, back, back, back, back, "unpaid_limit"])
          expect((await onlinePaymentOf(headers))!.reason).toBe("unpaid_limit")
          expect(await kindsTold(headers)).toEqual(["unpaid_holds"])
        })

        it("keep one whose payment came later and made no order through the store's fault, and never one paid in time", async () => {
          /** A payment whose order can't be made: the database goes away meanwhile, and Medusa gives it back. */
          const paidForNothing = async (headers: Headers, minutes: number) => {
            const { attempt_id, razorpay: handoff } = await pressed(await bag(headers), headers)
            // The database stamps the row by its own clock.
            await dbConnection.raw(`update payment_attempt set created_at = ? where id = ?`, [
              ...[new Date(Date.now() + offset), attempt_id],
            ])
            advance(minutes * MINUTE)
            razorpay.pay({ order_id: handoff.order_id })
            const write = jest
              .spyOn(container.resolve(Modules.ORDER), "addOrderTransactions")
              .mockRejectedValueOnce(new Error("Connection terminated unexpectedly"))
            const { status, refund_reason } = await confirmed(attempt_id, headers)
            write.mockRestore()
            expect({ status, refund_reason }).toEqual({
              ...{ status: "refund_pending", refund_reason: "order_not_made" },
            })
          }
          const [late, inTime] = [await newAccount(), await newAccount()]
          await leaveUnpaid(5, late)
          await paidForNothing(late, 11)
          await leaveUnpaid(5, inTime)
          await paidForNothing(inTime, 0)

          expect((await press(await bag(late), late)).data.code).toBe("unpaid_limit")
          expect((await press(await bag(inTime), inTime)).status).toBe(200)
        })

        it("keep one whose late payment goes back since its promotion had ended, and none whose payment came in time and made the order", async () => {
          /** Pay pressed for a bag at 20% off, whose promotion the operator then ends, and paid later. */
          const paidOnceItEnded = async (headers: Headers, minutes: number) => {
            const code = `ENDED${minutes}`
            const { data } = await api.post(
              "/admin/promotions",
              {
                ...{ code, type: "standard", status: "active", is_automatic: false },
                is_tax_inclusive: true,
                application_method: {
                  ...{ type: "percentage", target_type: "items", allocation: "each" },
                  ...{ max_quantity: 10, value: 20, currency_code: "inr" },
                },
              },
              { headers: admin }
            )
            const cart = await bag(headers)
            const promo_codes = [code]
            await api.post(`/store/carts/${cart}/promotions`, { promo_codes }, { headers })
            const { attempt_id, razorpay: handoff } = await pressedNow(cart, headers)
            await api.post(
              `/admin/promotions/${data.promotion.id}`,
              { status: "inactive" },
              { headers: admin }
            )
            advance(minutes * MINUTE)
            razorpay.pay({ order_id: handoff.order_id })
            const { status, refund_reason } = await confirmed(attempt_id, headers)
            return { status, refund_reason: refund_reason ?? null }
          }
          const [late, inTime] = [await newAccount(), await newAccount()]
          await leaveUnpaid(5, late)
          expect(await paidOnceItEnded(late, 11)).toEqual({
            ...{ status: "refund_pending", refund_reason: "order_not_made" },
          })
          await leaveUnpaid(5, inTime)
          expect(await paidOnceItEnded(inTime, 5)).toEqual({
            ...{ status: "converted", refund_reason: null },
          })

          expect((await press(await bag(late), late)).data.code).toBe("unpaid_limit")
          expect((await press(await bag(inTime), inTime)).status).toBe(200)
        })

        it("keep one whose late payment goes back since the operator made its piece dearer or took it off the shop, and never one paid in time", async () => {
          const deleted = ({ product_id }: CreatedPiece) =>
            api.delete(`/admin/products/${product_id}`, { headers: admin })
          for (const [change, minutes, refund_reason, sixth] of [
            [(one: CreatedPiece) => priced(one, 499), 11, "order_not_made", "unpaid_limit"],
            [deleted, 11, "unavailable", "unpaid_limit"],
            [deleted, 5, "unavailable", undefined],
          ] as const) {
            const headers = await newAccount()
            await leaveUnpaid(5, headers)
            const one = await onlyOne()
            const cart = await bag(headers, { lines: [{ piece: one }] })
            const { attempt_id, razorpay: handoff } = await pressedNow(cart, headers)
            await change(one)
            advance(minutes * MINUTE)
            razorpay.pay({ order_id: handoff.order_id })
            expect(await confirmed(attempt_id, headers)).toMatchObject({
              ...{ status: "refund_pending", refund_reason },
            })
            expect((await press(await bag(headers), headers)).data.code).toBe(sixth)
          }
        })

        it("don't close the checkout to the hold that runs, though it is the sixth", async () => {
          const headers = await newAccount()
          await leaveUnpaid(5, headers)
          const cart = await bag(headers)
          const { attempt_id } = await pressed(cart, headers)

          expect(await onlinePaymentOf(headers)).toBeNull()
          expect((await press(cart, headers)).data.attempt_id).toBe(attempt_id)
        })

        it("leave cash open at once, when three of them ran out within the hour", async () => {
          const headers = await newAccount()
          for (let at = 0; at < 3; at += 1) {
            await pressed(await bag(headers), headers)
            advance(10 * MINUTE + 1000)
          }

          const cart = await bag(headers)
          expect((await press(cart, headers)).data.code).toBe("rate_limited")
          expect((await press(cart, headers, "cod")).data.order).toBeTruthy()

          // One hold at a time stays for both ways to pay.
          const neighbour = await newAccount()
          await pressed(await bag(neighbour), neighbour)
          expect((await press(await bag(neighbour), neighbour, "cod")).data.code).toBe(
            "rate_limited"
          )
        })

        // The three holds an hour of ADR 0137, whose words name the minute that a press goes through again.
        it("are paused after three in an hour until the first of them is an hour old, and a press at that minute goes through", async () => {
          const headers = await newAccount()
          for (let at = 0; at < 3; at += 1) {
            await pressed(await bag(headers), headers)
            advance(12 * MINUTE)
          }
          const cart = await bag(headers)

          expect(await press(cart, headers)).toMatchObject({
            status: 429,
            data: {
              ...{ code: "rate_limited", details: { reason: "holds_an_hour" } },
              message: "We can hold pieces for you 3 times an hour while you pay.",
            },
          })
          // The page itself still offers paying online: the press alone says it.
          expect(await onlinePaymentOf(headers)).toBeNull()
          const paused = (await pressClosedOf(headers))!
          expect(paused.reason).toBe("holds_an_hour")
          const left = Date.parse(paused.opens_at) - (Date.now() + offset)
          expect(Math.abs(left - 24 * MINUTE)).toBeLessThan(MINUTE)

          advance(left - MINUTE)
          expect((await press(cart, headers)).data.code).toBe("rate_limited")
          advance(MINUTE)
          expect((await press(cart, headers)).status).toBe(200)
        })

        it("say the later of the two when the hour's three stand beside the day's six", async () => {
          const headers = await newAccount()
          await leaveUnpaid(3, headers)
          // The first of the six is a day old in ten minutes, and the first of the three an hour old later.
          advance(24 * 60 * MINUTE - (3 * 21 + 3 * 11 + 10) * MINUTE)
          for (let at = 0; at < 3; at += 1) {
            await pressed(await bag(headers), headers)
            advance(11 * MINUTE)
          }
          expect((await press(await bag(headers), headers)).data.code).toBe("unpaid_limit")
          const later = { reason: "holds_an_hour", opens_at: expect.any(String) }
          expect(await pressClosedOf(headers)).toEqual(later)
          expect(await onlinePaymentOf(headers)).toEqual(later)

          const { opens_at } = (await pressClosedOf(headers))!
          advance(Date.parse(opens_at) - (Date.now() + offset))
          expect((await press(await bag(headers), headers)).status).toBe(200)
        })

        it("tell the operator once, as the sixth starts, however often the account presses after", async () => {
          const headers = await newAccount()
          await leaveUnpaid(6, headers)
          expect(await told(headers)).toEqual(["limit_reached"])
          expect(await kindsTold(headers)).toEqual(["unpaid_holds"])

          const cart = await bag(headers)
          await press(cart, headers)
          await press(cart, headers)
          expect(await told(headers)).toHaveLength(1)
        })
      })

      // One hold at a time (ADR 0137), whose words name the end of the one that runs (ADR 0204).
      describe("a payment that is open for another bag", () => {
        it("refuses Pay and Place order in words of its own until its hold ends, and the store says when that is", async () => {
          const headers = await newAccount()
          expect(await openPaymentOf(headers)).toBeNull()
          const first = await bag(headers)
          const { attempt_id, expires_at } = await pressed(first, headers)
          const second = await bag(headers)

          for (const provider of ["razorpay", "cod"] as const) {
            const refused = await press(second, headers, provider)
            expect(refused).toMatchObject({
              status: 429,
              data: {
                ...{ code: "rate_limited", details: { reason: "payment_open" } },
                message: "You have another payment open. Finish it, or try again in 10 minutes.",
              },
            })
            const wait = Number(refused.headers["retry-after"])
            expect(Math.abs(wait - 10 * 60)).toBeLessThan(60)
          }
          expect(await attemptsOf(second)).toEqual([])
          expect(await openPaymentOf(headers)).toEqual({ ends_at: expires_at })
          // The bag that is being paid for goes on, and its checkout closes nothing.
          expect((await pressed(first, headers)).attempt_id).toBe(attempt_id)
          expect(await onlinePaymentOf(headers)).toBeNull()

          advance(Date.parse(expires_at) - (Date.now() + offset))
          expect(await openPaymentOf(headers)).toBeNull()
          expect((await press(second, headers, "cod")).data.order).toBeTruthy()
        })

        it("is the account's own, and no other's of its mailbox", async () => {
          const name = `asha${randomInt(100_000_000)}`
          const account = async (email: string): Promise<Headers> => ({
            ...storefront,
            ...(await accountHolder(api, storefront, email)),
          })
          const one = await account(`${name}@example.com`)
          const other = await account(`${name}+a@example.com`)
          await pressed(await bag(one), one)

          expect(await openPaymentOf(one)).not.toBeNull()
          expect(await openPaymentOf(other)).toBeNull()
          expect((await press(await bag(other), other)).status).toBe(200)
        })
      })

      describe("the payments of a day that went back for a changed bag", () => {
        it("are three at the most, and then paying online waits while cash goes on", async () => {
          const headers = await newAccount()
          await paidForAChangedBag(headers)
          advance(HOUR)
          await paidForAChangedBag(headers)
          expect(await told(headers)).toEqual([])
          advance(HOUR)
          await paidForAChangedBag(headers)

          const cart = await bag(headers)
          const refused = await press(cart, headers)

          expect(refused).toMatchObject({
            status: 429,
            data: {
              code: "payments_back_limit",
              message: customerMessage("payments_back_limit"),
            },
          })
          const wait = 22 * 60 * 60
          expect(Math.abs(Number(refused.headers["retry-after"]) - wait)).toBeLessThan(60)
          expect(await attemptsOf(cart)).toEqual([])
          expect((await onlinePaymentOf(headers))!.reason).toBe("payments_back_limit")
          expect((await press(cart, headers, "cod")).data.order).toBeTruthy()
          expect(await told(headers)).toEqual(["limit_reached"])
          expect(await kindsTold(headers)).toEqual(["payments_back"])

          advance(wait * 1000 + MINUTE)
          expect((await press(await bag(headers), headers)).status).toBe(200)
        })

        it("count one that goes back today, though its hold is from before yesterday", async () => {
          const headers = await newAccount()
          const attempts: { attempt_id: string; razorpay: { order_id: string } }[] = []
          for (let at = 0; at < 3; at += 1) {
            const cart = await bag(headers)
            attempts.push(await pressed(cart, headers))
            const line = { variant_id: other.variant_id, quantity: 1 }
            await api.post(`/store/carts/${cart}/line-items`, line, { headers })
            advance(21 * MINUTE)
          }
          advance(25 * HOUR)
          expect(await onlinePaymentOf(headers)).toBeNull()

          for (const { attempt_id, razorpay: handoff } of attempts) {
            razorpay.pay({ order_id: handoff.order_id })
            expect((await confirmed(attempt_id, headers)).refund_reason).toBe("bag_changed")
          }

          expect((await onlinePaymentOf(headers))!.reason).toBe("payments_back_limit")
          const refused = await press(await bag(headers), headers)
          expect(refused.data.code).toBe("payments_back_limit")
        })

        it("never count one that went back for the store's own sake, though the shopper ordered the bag again since", async () => {
          const headers = await newAccount()
          await paidForAChangedBag(headers)
          await paidForAChangedBag(headers)

          // The database goes away as the order is made, and Razorpay as Medusa gives the payment back.
          const cart = await bag(headers)
          const first = await pressed(cart, headers)
          razorpay.pay({ order_id: first.razorpay.order_id })
          razorpay.refundMode(first.razorpay.order_id, "refused")
          const write = jest
            .spyOn(container.resolve(Modules.ORDER), "addOrderTransactions")
            .mockRejectedValueOnce(new Error("Connection terminated unexpectedly"))
          expect((await confirmed(first.attempt_id, headers)).status).toBe("settling")
          write.mockRestore()
          const second = await pressed(cart, headers)
          razorpay.pay({ id: "pay_Second00000001", order_id: second.razorpay.order_id })
          expect((await confirmed(second.attempt_id, headers)).status).toBe("converted")
          razorpay.refundMode(first.razorpay.order_id, "processed")
          advance(3 * MINUTE)
          await reconcilePaymentAttempts(container)

          const [row] = await checkout.listPaymentAttempts({ id: first.attempt_id })
          expect(row).toMatchObject({ status: "refund_pending", last_error: "order_not_made" })
          expect(await onlinePaymentOf(headers)).toBeNull()
        })

        it("never count one whose bag the store itself brought to today's price once the hold was over, and count one that the shopper pressed for again or changed the total of in it", async () => {
          const headers = await newAccount()
          for (let turn = 0; turn < 3; turn += 1) {
            const one = await onlyOne()
            const cart = await bag(headers, { lines: [{ piece: one }] })
            const { attempt_id, razorpay: handoff } = await pressedNow(cart, headers)
            await priced(one, 499)
            advance(11 * MINUTE)
            expect((await press(cart, headers)).data.code).toBe("total_changed")
            // The window of the first press is open still, or its bank answers now.
            razorpay.pay({ order_id: handoff.order_id })
            expect(await confirmed(attempt_id, headers)).toMatchObject({
              ...{ status: "refund_pending", refund_reason: "order_not_made" },
            })
            advance(10 * MINUTE)
          }
          expect(await onlinePaymentOf(headers)).toBeNull()
          expect(await kindsTold(headers)).toEqual([])

          // Pressed again at the new total, and then paid in the first window all the same.
          const again = await newAccount()
          const one = await onlyOne()
          const twice = await bag(again, { lines: [{ piece: one }] })
          const first = await pressedNow(twice, again)
          await priced(one, 499)
          advance(11 * MINUTE)
          expect((await press(twice, again)).data.code).toBe("total_changed")
          await pressedNow(twice, again)
          razorpay.pay({ order_id: first.razorpay.order_id })
          expect((await confirmed(first.attempt_id, again)).refund_reason).toBe("bag_changed")

          const code = "TAKENOFF"
          await api.post(
            "/admin/promotions",
            {
              ...{ code, type: "standard", status: "active", is_automatic: false },
              is_tax_inclusive: true,
              application_method: {
                ...{ type: "percentage", target_type: "items", allocation: "each" },
                ...{ max_quantity: 10, value: 20, currency_code: "inr" },
              },
            },
            { headers: admin }
          )
          const theirs = await newAccount()
          const cart = await bag(theirs)
          const promo_codes = [code]
          await api.post(`/store/carts/${cart}/promotions`, { promo_codes }, { headers: theirs })
          const { attempt_id, razorpay: handoff } = await pressedNow(cart, theirs)
          await api.delete(`/store/carts/${cart}/promotions`, {
            headers: theirs,
            data: { promo_codes },
          })
          razorpay.pay({ order_id: handoff.order_id })
          expect((await confirmed(attempt_id, theirs)).refund_reason).toBe("bag_changed")
        })

        // ADR 0205. The three cash orders are on their way, so cash is closed after them, and says so.
        it("never count one whose bag the shopper then ordered in cash: three in a day leave paying online open", async () => {
          const headers = await newAccount()
          for (let turn = 0; turn < 3; turn += 1) {
            const cart = await bag(headers)
            const { attempt_id, razorpay: handoff } = await pressed(cart, headers)
            expect((await press(cart, headers, "cod")).data.order).toBeTruthy()
            razorpay.pay({ order_id: handoff.order_id })
            expect(await confirmed(attempt_id, headers)).toMatchObject({
              ...{ status: "refund_pending", refund_reason: "paid_in_cash_instead" },
            })
          }

          expect(await onlinePaymentOf(headers)).toBeNull()
          expect((await press(await bag(headers), headers)).status).toBe(200)
          expect(await kindsTold(headers)).toEqual(["cash_orders"])
        })

        // As above, with the bag's page in place of the press: it writes the same (ADR 0194).
        it("never count one whose bag its page brought to date once the hold was over: a price, a promotion that began or ended, or a price beside a piece that is off the shop", async () => {
          const headers = await newAccount()
          const forAll = async () => {
            const body = {
              ...{ code: `FORALL${Date.now()}`, type: "standard", status: "active" },
              ...{ is_automatic: true, is_tax_inclusive: true },
              application_method: {
                ...{ type: "percentage", target_type: "items", allocation: "each" },
                ...{ max_quantity: 10, value: 20, currency_code: "inr" },
              },
            }
            const { data } = await api.post("/admin/promotions", body, { headers: admin })
            return () => api.delete(`/admin/promotions/${data.promotion.id}`, { headers: admin })
          }
          /** Pay pressed, something moved once its hold was over, the bag's page opened, and then paid. */
          const paidAfter = async (
            lines: Line[],
            move: () => Promise<unknown>,
            total: number
          ): Promise<void> => {
            const cart = await bag(headers, { lines })
            const { attempt_id, razorpay: handoff } = await pressedNow(cart, headers)
            advance(11 * MINUTE)
            await move()
            const opened = await api.post(
              `/store/carts/${cart}/today?fields=total`,
              {},
              { headers }
            )
            expect(opened.data.cart.total).toBe(total)
            razorpay.pay({ order_id: handoff.order_id })
            expect(await confirmed(attempt_id, headers)).toMatchObject({
              ...{ status: "refund_pending", refund_reason: "order_not_made", order: null },
            })
            advance(15 * MINUTE)
          }

          const [dearer, beside, gone] = [await onlyOne(), await onlyOne(), await onlyOne()]
          await paidAfter([{ piece: dearer }], () => priced(dearer, 499), 598)

          let ended = async (): Promise<unknown> => null
          const begins = async () => {
            ended = await forAll()
          }
          // ₹299 less a fifth, and ₹99.
          await paidAfter([{ piece: await onlyOne() }], begins, 338.2)
          await paidAfter([{ piece: await onlyOne() }], () => ended(), 398)

          const unpublished = async () => {
            const path = `/admin/products/${gone.product_id}`
            await api.post(path, { status: "draft" }, { headers: admin })
            await priced(beside, 499)
          }
          await paidAfter([{ piece: beside }, { piece: gone }], unpublished, 897)

          expect(await onlinePaymentOf(headers)).toBeNull()
          expect(await kindsTold(headers)).not.toContain("payments_back")
        })

        it("never stop a payment that is under way: it still makes its order", async () => {
          const headers = await newAccount()
          await paidForAChangedBag(headers)
          await paidForAChangedBag(headers)
          const paying = await pressed(await bag(headers), headers)
          // A third one goes back meanwhile: its row says so.
          const [sent] = await checkout.listPaymentAttempts({ last_error: "attempt_superseded" })
          await checkout.createPaymentAttempts({
            ...{ cart_id: sent!.cart_id, provider: "razorpay", status: "refunded" },
            ...{ content_hash: "sent-back", amount_paise: 100, hold_lines: { lines: [] } },
            ...{ expires_at: new Date(Date.now() + offset), last_error: "attempt_superseded" },
          })

          razorpay.pay({ order_id: paying.razorpay.order_id })
          expect((await confirmed(paying.attempt_id, headers)).status).toBe("converted")
        })
      })

      describe("the cash orders on their way", () => {
        it("are three at the most for one account: the fourth holds nothing, and can be paid online", async () => {
          const headers = await newAccount()
          await cashOrder(headers)
          await cashOrder(headers)
          expect(await told(headers)).toEqual([])
          const cart = await bag(headers)
          expect(await cashAtCheckout(cart, headers)).toEqual({
            ...{ cod_available: true, cod_reason: null },
          })
          await cashOrder(headers)
          expect(await kindsTold(headers)).toEqual(["cash_orders"])

          // The checkout says so before the press.
          expect(await cashAtCheckout(cart, headers)).toEqual({
            ...{ cod_available: false, cod_reason: "cash_orders_open" },
          })
          const refused = await press(cart, headers, "cod")
          expect(refused).toMatchObject({
            status: 422,
            data: { code: "cash_orders_open", message: customerMessage("cash_orders_open") },
          })
          expect(await attemptsOf(cart)).toEqual([])
          expect((await press(cart, headers)).status).toBe(200)
          expect(await told(headers)).toHaveLength(1)
        })

        it("take one of an account's presses at the same moment, whatever number each goes to", async () => {
          const headers = await newAccount()
          await cashOrder(headers)
          await cashOrder(headers)
          const bags: string[] = []
          for (let at = 0; at < 4; at += 1) bags.push(await bag(headers))

          const answers = await Promise.all(bags.map((cart) => press(cart, headers, "cod")))

          expect(answers.map(({ status }) => status).sort()).toEqual([200, 422, 422, 422])
        })

        it("never count an order that was paid online", async () => {
          const headers = await newAccount()
          for (let at = 0; at < 3; at += 1) {
            const { attempt_id, razorpay: handoff } = await pressed(await bag(headers), headers)
            razorpay.pay({ order_id: handoff.order_id })
            expect((await confirmed(attempt_id, headers)).status).toBe("converted")
          }

          const cart = await bag(headers)
          expect((await cashAtCheckout(cart, headers)).cod_available).toBe(true)
          expect((await press(cart, headers, "cod")).status).toBe(200)
        })

        it("are no longer on their way once one is delivered, came back or was cancelled", async () => {
          const headers = await newAccount()
          const orders = [
            await cashOrder(headers),
            await cashOrder(headers),
            await cashOrder(headers),
          ]
          const cart = await bag(headers)
          const isOpen = async () => (await cashAtCheckout(cart, headers)).cod_available
          const operator = { headers: admin }

          /** Create shipment, and the parcel's fulfilment and AWB. */
          const shipped = async (orderId: string) => {
            expect((await shipOrder(api, admin, orderId, { cod_confirmed: true })).status).toBe(200)
            const [row] = await container
              .resolve<LogisticsModuleService>(LOGISTICS_MODULE)
              .listShipments({ order_id: orderId })
            return row!
          }
          const scanned = async (awb: string, status: string) => {
            const body = await courierScan(awb, status)
            const token = String(process.env.SHIPROCKET_WEBHOOK_TOKEN)
            await api.post("/webhooks/courier-events", body, { headers: { "x-api-key": token } })
            await eventsHaveRun()
          }

          expect(await isOpen()).toBe(false)
          await api.post(`/admin/orders/${orders[0]}/cancel`, {}, operator)
          expect(await isOpen()).toBe(true)

          await cashOrder(headers)
          const delivered = await shipped(orders[1]!)
          expect(await isOpen()).toBe(false)
          await scanned(delivered.awb!, "DELIVERED")
          expect(await isOpen()).toBe(true)

          await cashOrder(headers)
          const back = await shipped(orders[2]!)
          await scanned(back.awb!, "RTO INITIATED")
          expect(await isOpen()).toBe(false)
          await scanned(back.awb!, "RTO DELIVERED")
          expect(await isOpen()).toBe(true)
          expect((await press(cart, headers, "cod")).status).toBe(200)
        })

        it("count for the mobile number they go to as well, however it is written, whichever account orders", async () => {
          const phone = newPhone()
          const digits = phone.slice(3)
          const orders: string[] = []
          for (let at = 0; at < 3; at += 1) orders.push(await cashOrder(await newAccount(), phone))
          // The operator wrote one of them another way in Admin.
          const { data } = await query().graph({
            entity: "order",
            fields: ["shipping_address.*"],
            filters: { id: orders[0]! },
          })
          const kept = data[0]!.shipping_address!
          await container.resolve(Modules.ORDER).updateOrderAddresses({
            ...{ id: kept.id, phone: `0${digits.slice(0, 5)} ${digits.slice(5)}` },
          })

          const headers = await newAccount()
          const refused = await press(await bag(headers, { phone }), headers, "cod")
          expect(refused.data.code).toBe("cash_orders_open")
          expect((await press(await bag(headers), headers, "cod")).status).toBe(200)
          expect((await press(await bag(headers, { phone }), headers)).status).toBe(200)
        })

        it("go to the number they were counted for: one that is changed before the order is made makes none", async () => {
          const headers = await newAccount()
          /** A cash order stopped between its two halves, the count and the making (place-cod-order.ts). */
          const counted = async (change: (cart: string) => Promise<unknown>) => {
            const cart = await bag(headers)
            const { data } = await api.get(`/store/carts/${cart}?fields=total`, { headers })
            const total_paise = toPaise(Number(data.cart.total))
            const { result: start } = await startPaymentAttemptWorkflow(container).run({
              input: { cart_id: cart, provider: "cod", total_paise },
            })
            await change(cart)
            const { result } = await settlePaymentAttemptWorkflow(container).run({
              input: { attempt_id: start.attempt.id, place_cod_order: true },
            })
            return { status: result.attempt.status, refusal: result.refusal }
          }

          const moved = (cart: string) =>
            api.post(
              `/store/carts/${cart}`,
              { shipping_address: checkoutAddress({ phone: newPhone() }) },
              { headers }
            )
          expect(await counted(moved)).toEqual({
            ...{ status: "expired", refusal: "attempt_superseded" },
          })
          expect(await counted(async () => {})).toEqual({ status: "converted", refusal: null })
        })

        it("take one of two accounts that order to one number at the same moment, and never both", async () => {
          const phone = newPhone()
          await cashOrder(await newAccount(), phone)
          await cashOrder(await newAccount(), phone)
          const presses: (() => Promise<Answer>)[] = []
          for (let at = 0; at < 3; at += 1) {
            const headers = await newAccount()
            const cart = await bag(headers, { phone })
            presses.push(() => press(cart, headers, "cod"))
          }

          const answers = await Promise.all(presses.map((one) => one()))

          expect(answers.map(({ status }) => status).sort()).toEqual([200, 422, 422])
        })
      })

      describe("the cash parcels that came back", () => {
        const DAY = 24 * HOUR
        /** What the operator read of the account, in the store's own sentences. */
        const read = async (headers: Headers) =>
          (await sentry.reported(await customerOf(headers), "customer_id")).map(
            ({ value }) => value
          )

        /** An order whose parcel the courier brought back to the warehouse. */
        async function bringBack(orderId: string): Promise<void> {
          expect((await shipOrder(api, admin, orderId, { cod_confirmed: true })).status).toBe(200)
          const [row] = await container
            .resolve<LogisticsModuleService>(LOGISTICS_MODULE)
            .listShipments({ order_id: orderId })
          const body = await courierScan(row!.awb!, "RTO DELIVERED")
          const token = String(process.env.SHIPROCKET_WEBHOOK_TOKEN)
          await api.post("/webhooks/courier-events", body, { headers: { "x-api-key": token } })
          await eventsHaveRun()
        }

        it("are told with the press that fills the cash orders, the account's or its number's, whichever are more", async () => {
          const [headers, others] = [await newAccount(), await newAccount()]
          const phone = newPhone()
          await bringBack(await cashOrder(headers))
          await bringBack(await cashOrder(others, phone))
          await bringBack(await cashOrder(others, phone))
          await cashOrder(headers, phone)
          await cashOrder(headers)
          expect(await read(headers)).toEqual([])

          await cashOrder(headers, phone)

          expect(await kindsTold(headers)).toEqual(["cash_orders"])
          expect(await read(headers)).toEqual([
            "An account, or its mobile number, has as many cash orders on their way as it can. 2 cash parcels of theirs came back to the warehouse in the last 90 days",
          ])
        })

        it("are told from the third on with the next cash order, once, though the account is at no limit", async () => {
          const headers = await newAccount()
          for (let at = 0; at < 3; at += 1) await bringBack(await cashOrder(headers))
          await pressed(await bag(headers), headers)
          expect(await read(headers)).toEqual([])
          advance(11 * MINUTE)

          await cashOrder(headers)
          await cashOrder(headers)

          expect(await kindsTold(headers)).toEqual(["parcels_back"])
          expect(await read(headers)).toEqual([
            "An account, or its mobile number, orders in cash again. 3 cash parcels of theirs came back to the warehouse in the last 90 days",
          ])
        })

        it("are forgotten after 90 days", async () => {
          const headers = await newAccount()
          for (let at = 0; at < 3; at += 1) await bringBack(await cashOrder(headers))
          advance(91 * DAY)

          for (let at = 0; at < 3; at += 1) await cashOrder(headers)

          expect(await read(headers)).toEqual([
            "An account, or its mobile number, has as many cash orders on their way as it can. No cash parcels of theirs came back to the warehouse in the last 90 days",
          ])
          advance(-91 * DAY)
        })
      })

      describe("a customer whom the operator let through", () => {
        it("orders in cash and pays online past the limits of a day, and nobody is told", async () => {
          const headers = await newAccount()
          const created = await api.post(
            "/admin/customer-groups",
            { name: "No payment limits" },
            { headers: admin }
          )
          await api.post(
            `/admin/customer-groups/${created.data.customer_group.id}/customers`,
            { add: [await customerOf(headers)] },
            { headers: admin }
          )

          for (let at = 0; at < 4; at += 1) await cashOrder(headers)
          expect(await cashAtCheckout(await bag(headers), headers)).toEqual({
            ...{ cod_available: true, cod_reason: null },
          })
          await leaveUnpaid(7, headers)

          expect(await onlinePaymentOf(headers)).toBeNull()
          expect(await told(headers)).toEqual([])
        })
      })
    })
  },
})
