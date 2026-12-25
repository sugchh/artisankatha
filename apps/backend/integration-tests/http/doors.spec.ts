import { globSync } from "node:fs"
import { dirname, resolve } from "node:path"

import { TURNSTILE_TOKEN_HEADER } from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { setupStore } from "../../src/scripts/setup-store"
import { signInOperator } from "../helpers/admin"
import { catalogFixture, createPiece, type CreatedPiece } from "../helpers/catalog"
import { eventsHaveRun } from "../helpers/events"
import { draftOrder, orderPlacer, type OrderPlacer } from "../helpers/orders"
import { standInRazorpay } from "../helpers/razorpay"
import { standInShiprocket } from "../helpers/shiprocket"
import { accountHolder } from "../helpers/shopper"
import { PASSING_TOKEN } from "../helpers/turnstile"

jest.setTimeout(300_000)

// Which of Medusa's own routes under /store may change something (ADR 0195): the ones the storefront
// calls, and the few the store's own cases go through, each kept to its cart's customer. The routes
// are read from the files that Medusa loads them from. So an upgrade that brings a new one that an
// open path would let through turns the first case red until somebody decides about it.

const razorpay = standInRazorpay()
standInShiprocket()

const KOLKATA = "700029"

/** An id of the right shape that names nothing. */
const NOBODYS = "none_01KD000000000000000000000Z"

/** The routes under a folder of route files that can change something, as `METHOD /store/…`. */
function writesUnder(api: string): string[] {
  return globSync("store/**/route.{js,ts}", { cwd: api })
    .flatMap((file) => {
      const path = `/${dirname(file)}`.replace(/\[(\w+)\]/g, ":$1")
      const methods = Object.keys(require(resolve(api, file)) as object)
      return methods
        .filter((name) => /^(POST|PUT|PATCH|DELETE)$/.test(name))
        .map((method) => `${method} ${path}`)
    })
    .sort()
}

const MEDUSAS = writesUnder(resolve(dirname(require.resolve("@medusajs/medusa")), "api"))
const THE_STORES = writesUnder(resolve(__dirname, "../../src/api"))

/** The writes of Medusa's own that stand open. */
const OPEN = [
  "DELETE /store/carts/:id/line-items/:line_id",
  "DELETE /store/carts/:id/promotions",
  "DELETE /store/customers/me/addresses/:address_id",
  "POST /store/carts",
  "POST /store/carts/:id",
  "POST /store/carts/:id/complete",
  "POST /store/carts/:id/customer",
  "POST /store/carts/:id/line-items",
  "POST /store/carts/:id/line-items/:line_id",
  "POST /store/carts/:id/promotions",
  "POST /store/carts/:id/shipping-methods",
  "POST /store/customers",
  "POST /store/customers/me",
  "POST /store/customers/me/addresses",
  "POST /store/customers/me/addresses/:address_id",
  "POST /store/payment-collections",
  "POST /store/payment-collections/:id/payment-sessions",
  "POST /store/payment-collections/:id/payment-sessions/:session_id",
]

type Caller = Readonly<{ headers: Record<string, string> }>

medusaIntegrationTestRunner({
  moduleName: "doors",
  testSuite: ({ api, getContainer }) => {
    describe("the writes of the Store API", () => {
      let container: MedusaContainer
      let storefront: Record<string, string>
      let placer: OrderPlacer
      let piece: CreatedPiece

      const account = async (): Promise<Record<string, string>> => ({
        ...storefront,
        ...(await accountHolder(api, storefront)),
      })

      /** What a caller gets for a route, whatever it is: its status and its body. */
      async function answerOf(route: string, { headers }: Caller, id = NOBODYS) {
        const [method, path] = route.split(" ") as [string, string]
        const url = path.replace(/:\w+/g, id)
        const body = method === "DELETE" ? {} : { data: {} }
        const asked = { method, url, headers, validateStatus: () => true, ...body }
        const { status, data } = await api.request(asked)
        return { status, said: String(data).replace(url, "…") }
      }

      /** Which of the routes answer something else than a path the store doesn't have. */
      async function openOf(
        routes: readonly string[],
        caller: Caller,
        id?: string
      ): Promise<string[]> {
        const open: string[] = []
        for (const route of routes) {
          const [method] = route.split(" ")
          const nowhere = await answerOf(`${method} /store/nowhere/at/all`, caller)
          expect(nowhere.status).toBe(404)
          const answer = await answerOf(route, caller, id)
          if (JSON.stringify(answer) !== JSON.stringify(nowhere)) open.push(route)
        }
        return open
      }

      beforeAll(async () => {
        container = getContainer()
        const { publishableKey } = await setupStore(container)
        storefront = { "x-publishable-api-key": String(publishableKey) }
        const { data: regions } = await container
          .resolve(ContainerRegistrationKeys.QUERY)
          .graph({ entity: "region", fields: ["id"] })
        placer = orderPlacer({ api, headers: storefront, regionId: regions[0]!.id, razorpay })
        piece = await createPiece(container, await catalogFixture(container), {
          ...{ handle: "door-stole", title: "Kantha Stole", sku: "KANTHA-STO-001", price: 1499 },
          stocked: 20,
        })
      })

      afterEach(() => eventsHaveRun())

      it("are Medusa's own only where the store opened them, for a stranger and for an account alike", async () => {
        expect(MEDUSAS).toEqual(expect.arrayContaining(OPEN))
        expect(await openOf(MEDUSAS, { headers: storefront })).toEqual(OPEN)
        expect(await openOf(MEDUSAS, { headers: await account() })).toEqual(OPEN)
      })

      it("are all of the store's own", async () => {
        expect(THE_STORES.length).toBeGreaterThan(0)
        expect(await openOf(THE_STORES, { headers: storefront })).toEqual(THE_STORES)
      })

      it("take an id where one stands and never a word, so a later route beside it stays shut", async () => {
        const withAnId = OPEN.filter((route) => route.includes(":"))
        expect(await openOf(withAnId, { headers: await account() }, "merge")).toEqual([])
      })

      it("leave the payment sessions of a collection with no bag to the operator", async () => {
        const collection = await container
          .resolve(Modules.PAYMENT)
          .createPaymentCollections({ currency_code: "inr", amount: 100 })
        const sessions = `/store/payment-collections/${collection.id}/payment-sessions`

        for (const headers of [storefront, await account()]) {
          const body = { provider_id: "pp_razorpay_razorpay" }
          const { status } = await api.post(sessions, body, { headers, validateStatus: () => true })
          expect(status).toBe(404)
        }
      })

      it("leave a payment that is under way to the shopper who started it", async () => {
        const mine = [{ piece }]
        const { cartId, started, pay } = await placer.pressedPay(mine, KOLKATA, await account())
        const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "cart",
          fields: ["payment_collection.id", "payment_collection.payment_sessions.id"],
          filters: { id: cartId },
        })
        const collection = data[0]!.payment_collection!
        const sessions = `/store/payment-collections/${collection.id}/payment-sessions`
        const session = `${sessions}/${collection.payment_sessions![0]!.id}`

        for (const who of [storefront, await account()]) {
          const headers = { ...who, [TURNSTILE_TOKEN_HEADER]: PASSING_TOKEN }
          const config = { headers, validateStatus: () => true }
          const tries = [
            await api.post(session, { client_data: { razorpay_payment_id: "pay_1" } }, config),
            await api.post(sessions, { provider_id: "pp_cod_cod" }, config),
            await api.post(sessions, { provider_id: "pp_razorpay_razorpay" }, config),
          ]
          expect(tries.map(({ status }) => status)).toEqual([404, 404, 404])
        }

        const { confirmed } = await pay()
        expect(confirmed).toMatchObject({ attempt_id: started.attempt_id, status: "converted" })
      })
    })

    describe("the writes of Medusa's Admin API that would go round the store's rules", () => {
      let container: MedusaContainer
      let headers: Record<string, string>

      beforeAll(async () => {
        container = getContainer()
        await setupStore(container)
        headers = await signInOperator(container, api)
      })

      const pressed = async (path: string, body: object = {}) => {
        const { status, data } = await api.post(path, body, {
          ...{ headers, validateStatus: () => true },
        })
        return { status, said: data.message }
      }

      it("run no workflow by hand, and end no step of one, while its runs can still be read", async () => {
        const refused = {
          status: 400,
          said:
            "Nothing was run. The store runs its workflows by itself, and one that is run or " +
            "finished by hand goes round the store's checks. Use Admin's own button for what you want to do.",
        }
        const workflow = "/admin/workflows-executions/create-order-credit-lines"
        const step = { transaction_id: "none", step_id: "none", response: {} }

        expect(await pressed(`${workflow}/run`, { input: {} })).toEqual(refused)
        expect(await pressed(`${workflow}/steps/success`, step)).toEqual(refused)
        expect(await pressed(`${workflow}/steps/failure`, step)).toEqual(refused)
        expect((await api.get("/admin/workflows-executions", { headers })).status).toBe(200)
      })

      it("make no draft order, and no order of one from before, which can be deleted", async () => {
        const { data } = await container
          .resolve(ContainerRegistrationKeys.QUERY)
          .graph({ entity: "region", fields: ["id"] })
        const draft = { region_id: data[0]!.id, email: "asha@example.com" }

        expect(await pressed("/admin/draft-orders", draft)).toEqual({
          status: 400,
          said:
            "Nothing was saved. The store makes no draft orders, since one could become an order " +
            "that nobody has paid for. Have the shopper order in the shop, online or in cash.",
        })

        const path = `/admin/draft-orders/${await draftOrder(container, draft)}`
        expect(await pressed(`${path}/convert-to-order`)).toEqual({
          status: 400,
          said:
            "Nothing was saved. The store makes no order of a draft, since nobody has paid for it. " +
            "Delete the draft, and have the shopper order in the shop, online or in cash.",
        })
        expect((await api.get(path, { headers })).data.draft_order.status).toBe("draft")
        expect((await api.delete(path, { headers })).status).toBe(200)
      })

      it("change nothing on a draft from before: no piece, no delivery and no address", async () => {
        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        const { data: regions } = await query.graph({ entity: "region", fields: ["id"] })
        const { data: options } = await query.graph({ entity: "shipping_option", fields: ["id"] })
        const address = { country_code: "in", province: "in-wb", postal_code: KOLKATA }
        const draft = { region_id: regions[0]!.id, email: "asha@example.com" }
        const id = await draftOrder(container, { ...draft, shipping_address: address })
        const path = `/admin/draft-orders/${id}`
        const refused = {
          status: 400,
          said:
            "Nothing was saved. The store makes no order of a draft, since nobody has paid for it. " +
            "Delete the draft, and have the shopper order in the shop, online or in cash.",
        }

        expect([
          await pressed(`${path}/edit`),
          await pressed(`${path}/edit/items`, { items: [{ variant_id: NOBODYS, quantity: 1 }] }),
          await pressed(`${path}/edit/shipping-methods`, { shipping_option_id: options[0]!.id }),
          await pressed(path, { shipping_address: { ...address, province: "in-mh" } }),
        ]).toEqual([refused, refused, refused, refused])
        expect((await api.get(path, { headers })).status).toBe(200)
      })
    })
  },
})
