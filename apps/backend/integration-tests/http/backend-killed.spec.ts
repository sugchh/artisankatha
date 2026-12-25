import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { redisClient } from "../../src/lib/redis"
import { CHECKOUT_MODULE } from "../../src/modules/checkout"
import { CHECKOUT_EVENTS } from "../../src/modules/checkout/attempt"
import { holdLinesColumn } from "../../src/modules/checkout/holds"
import type CheckoutModuleService from "../../src/modules/checkout/service"
import { setupStore } from "../../src/scripts/setup-store"
import { killBackends, startBackend } from "../helpers/backend"
import { catalogFixture, createPiece } from "../helpers/catalog"
import { EVENTS_QUEUE, eventsHaveRun, eventsInRedis, readyEvents } from "../helpers/events"
import { fakesOrigin } from "../helpers/fakes"
import { orderPlacer } from "../helpers/orders"
import { runScript } from "../helpers/script"
import { SENT, emailsAbout, eventually, holdEmailsTo } from "../helpers/ses"
import { accountHolder, shopper } from "../helpers/shopper"
import { emptyWorkerRedis } from "../helpers/worker-redis"

jest.setTimeout(300_000)

// An order's emails when the backend that sends them stops or dies (ADR 0164). A real second
// backend sends them, in a process of its own (helpers/backend.ts), and the test stops it as a
// release does or kills it as a crash does, starts another, and counts what the fake SES took. The
// fake holds its answer to the shopper, so the confirmation is under way for as long as it takes.
//
// The backend that the test runner boots takes the orders and announces them, and runs no event
// itself: Medusa's `server` mode, set before the runner reads the config.
//
// A script is a process of its own too, and it ends as soon as its work is done. The last case runs
// one and reads what it left in Redis for the backend.
process.env.MEDUSA_WORKER_MODE = "server"

const KOLKATA = "700029"
/** How long a busy runner gets for what takes a second or less. */
const SLOW_MS = 60_000
/**
 * How long an order's emails may take once a backend is back. An event whose backend died runs again
 * within a minute, and once more a minute later when it meets the dead backend's lock on an email.
 */
const BACK_MS = 180_000

/**
 * Lets the next backend look for a dead one's events as soon as it starts, which saves 30 seconds.
 * BullMQ allows one look in every 30 seconds, whichever backend makes it, and the second look to
 * find an event without its backend gives it out again. The dead backend's own last look would hold
 * the new one's first back. A backend that comes back after 30 seconds finds it forgotten too.
 */
const forgetLastLook = () => redisClient().del(`${EVENTS_QUEUE}:stalled-check`)

/** An order that was paid once at the fakes service's Razorpay, which every process can ask. */
async function paidAtRazorpay(amount: number) {
  const { RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET } = process.env
  const key = Buffer.from(`${RAZORPAY_KEY_ID}:${RAZORPAY_KEY_SECRET}`).toString("base64")
  const post = async (path: string, body: object) => {
    const response = await fetch(new URL(`/razorpay${path}`, fakesOrigin()), {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Basic ${key}` },
      body: JSON.stringify(body),
    })
    if (!response.ok) throw new Error(`the fake Razorpay answered ${response.status}`)
    return response.json()
  }
  const order = (await post("/orders", { amount, currency: "INR" })) as { id: string }
  const paid = await post(`/_fake/orders/${order.id}/pay`, { scenario: "paid" })
  const [payment] = (paid as { payments: { id: string }[] }).payments
  return { razorpay_order_id: order.id, razorpay_payment_id: payment!.id }
}

medusaIntegrationTestRunner({
  moduleName: "backend-killed",
  testSuite: ({ api, getContainer, dbConfig, dbConnection }) => {
    describe("an order's emails, when the backend that sends them", () => {
      let container: MedusaContainer
      /** A new account, ready to order: its email's code has come already. */
      let buyer: () => Promise<Readonly<{ email: string; place: () => Promise<string> }>>

      const start = () => startBackend(dbConfig.clientUrl)

      /** Waits until both emails of an order have gone, and holds that each came once, for good. */
      async function bothCameOnce(orderId: string) {
        const over = async () => {
          const statuses = Object.values(await emailsAbout(container, orderId)).map(
            ({ status }) => status
          )
          const { ready, taken } = await eventsInRedis()
          return statuses.join() === "success,success" && ready + taken === 0
        }
        // Out of time, the comparison says what is missing.
        await eventually(over, BACK_MS).catch(() => {})
        expect({
          emails: await emailsAbout(container, orderId),
          events: await eventsInRedis(),
        }).toEqual({
          emails: { "order-confirmed": SENT, "owner-new-order": SENT },
          events: { ready: 0, taken: 0, later: 0 },
        })
      }

      beforeAll(async () => {
        container = getContainer()
        const { publishableKey } = await setupStore(container)
        const headers = { "x-publishable-api-key": publishableKey }
        const { data: regions } = await container
          .resolve(ContainerRegistrationKeys.QUERY)
          .graph({ entity: "region", fields: ["id"] })
        const piece = await createPiece(container, await catalogFixture(container), {
          handle: "backend-killed",
          title: "Kantha Stole",
          sku: "KANTHA-STO-001",
          price: 1499,
          stocked: 1,
        })
        const placer = orderPlacer({ api, headers, regionId: regions[0]!.id })
        buyer = async () => {
          const { email } = shopper()
          const owner = await accountHolder(api, headers, email)
          return { email, place: () => placer.placedCod([{ piece }], KOLKATA, owner) }
        }
      })

      beforeEach(() => emptyWorkerRedis(process.env.REDIS_URL))
      afterEach(async () => {
        await killBackends()
        // One may have died in the middle of a scheduled job. That run never ends, and the test
        // runner would wait for it. Each case gets a new database.
        await dbConnection.raw("delete from workflow_execution")
      })

      it("is stopped in the middle of one as a release stops it, sends it and then exits", async () => {
        const [backend, { email, place }] = await Promise.all([start(), buyer()])
        const hold = await holdEmailsTo(email)
        const orderId = await place()
        await hold.untilUnderWay(1)

        backend.signal("SIGTERM")
        await eventually(async () => !(await backend.answers()), SLOW_MS)
        await hold.end()

        expect(await backend.gone()).toEqual({ code: 0, signal: null })
        await bothCameOnce(orderId)
      })

      it("is killed in the middle of one, sends it again once it is back, and not the one that went", async () => {
        const [backend, { email, place }] = await Promise.all([start(), buyer()])
        const hold = await holdEmailsTo(email)
        const orderId = await place()
        await hold.untilUnderWay(1)
        const alertWent = async () =>
          (await emailsAbout(container, orderId))["owner-new-order"]?.status === "success"
        await eventually(alertWent, SLOW_MS)

        backend.signal("SIGKILL")
        await backend.gone()
        await hold.untilUnderWay(0)
        await hold.end()
        expect(await emailsAbout(container, orderId)).toEqual({
          "order-confirmed": { status: "pending", came: 0 },
          "owner-new-order": SENT,
        })

        await forgetLastLook()
        await start()
        await bothCameOnce(orderId)
      })

      it("is killed with an order's event waiting, sends its emails once it is back", async () => {
        const [backend, { place }] = await Promise.all([start(), buyer()])
        await eventsHaveRun()
        // Frozen while it has nothing to do, it takes no event more, so the order's waits in Redis.
        backend.signal("SIGSTOP")
        const orderId = await place()
        const { ready, taken } = await eventsInRedis()
        expect({ waits: ready > 0, taken }).toEqual({ waits: true, taken: 0 })

        backend.signal("SIGKILL")
        await backend.gone()
        expect(await emailsAbout(container, orderId)).toEqual({})

        await start()
        await bothCameOnce(orderId)
      })
    })

    it("a backend whose Redis is emptied under it has both its jobs scheduled again within a minute", async () => {
      // Medusa's workflow engine keeps when each job runs next here (src/lib/job-schedules.ts).
      const scheduled = () => redisClient().zrange("bull:medusa-workflows-jobs:repeat", 0, -1)
      const both = ["schedule_job-finish-follow-ups", "schedule_job-reconcile-payment-attempts"]
      const backend = await startBackend(dbConfig.clientUrl)
      try {
        expect((await scheduled()).sort()).toEqual(both)

        await emptyWorkerRedis(process.env.REDIS_URL)
        expect(await scheduled()).toEqual([])
        await eventually(async () => (await scheduled()).length === both.length, SLOW_MS)

        expect((await scheduled()).sort()).toEqual(both)
        expect(await backend.answers()).toBe(true)
      } finally {
        await killBackends()
        await dbConnection.raw("delete from workflow_execution")
      }
    })

    it("refund-attempt has the refund's event in Redis before its process ends", async () => {
      const checkout = getContainer().resolve<CheckoutModuleService>(CHECKOUT_MODULE)
      const refused = await checkout.createPaymentAttempts({
        ...(await paidAtRazorpay(149900)),
        cart_id: "cart_refused",
        provider: "razorpay",
        status: "refund_failed",
        content_hash: "hash_refused",
        amount_paise: 149900,
        expires_at: new Date(),
        hold_lines: holdLinesColumn([{ inventory_item_id: "iitem_refused", quantity: 1 }]),
        refund_receipt: "late_refused",
        last_error: "attempt_superseded",
      })

      await runScript(dbConfig.clientUrl, "refund-attempt", refused.id)

      expect(await checkout.retrievePaymentAttempt(refused.id)).toMatchObject({
        status: "refund_pending",
        refund_id: expect.stringMatching(/^rfnd_/),
      })
      expect(await readyEvents(getContainer(), CHECKOUT_EVENTS.refunded_unavailable)).toEqual([
        { id: refused.id },
      ])
    })
  },
})
