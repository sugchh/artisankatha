import { isDeepStrictEqual } from "node:util"

import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { config } from "../../src/config/env"
import { setupStore } from "../../src/scripts/setup-store"
import { signInOperator } from "../helpers/admin"
import {
  catalogFixture,
  completeDetails,
  createPiece,
  type CatalogFixture,
  type CreatedPiece,
} from "../helpers/catalog"

jest.setTimeout(180_000)

// The storefront's cache follows Admin (04 D.4, E.2; T4.6): an operator's
// change through the Admin routes reaches the storefront's private
// /api/revalidate with the cache tags it touched. The seam is the network:
// the app runs in this process, so a spy on `fetch` answers for the
// storefront at STOREFRONT_INTERNAL_URL and records each post, and passes
// every other call through. Medusa's catalogue and store events reach the
// storefront through the `storefront-revalidate` subscriber, after the route
// answers; a product_details save reaches it through the details workflow's
// last step, before. Each test first waits for the event bus to go quiet, so
// no post from an earlier change is taken for this one's. The store
// switches the operator edits in Admin's metadata editor reach the
// storefront the same way, and the storefront then reads them, with the
// date ordering reopens, from GET /store/storefront (ADR-141).

type Post = Readonly<{ url: string; body: unknown }>

const CATALOG = { tags: ["catalog"] }
const SETTINGS = { tags: ["settings"] }

const QUIET_MS = 1_500
const EVENT_DEADLINE_MS = 15_000

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

medusaIntegrationTestRunner({
  moduleName: "storefront-revalidate",
  testSuite: ({ api, getContainer }) => {
    describe("the storefront revalidation", () => {
      if (config.phase !== "run") throw new Error("the integration tier boots a run")
      const storefront = config.storefrontInternalUrl

      let container: MedusaContainer
      let operator: { headers: Record<string, string> }
      let fixture: CatalogFixture
      let piece: CreatedPiece
      let posts: Post[] = []
      let answer: "ok" | "down" = "ok"
      let spy: jest.SpyInstance
      let shopper: { headers: Record<string, string> }

      const bodies = () => posts.map((post) => post.body)

      /** Waits until no post has arrived for QUIET_MS, then forgets every post so far. */
      const quiet = async () => {
        let seen = -1
        while (seen !== posts.length) {
          seen = posts.length
          await sleep(QUIET_MS)
        }
        posts = []
      }

      /** Waits for the storefront to be told this body. */
      const told = async (body: typeof CATALOG) => {
        const deadline = Date.now() + EVENT_DEADLINE_MS
        while (!bodies().some((sent) => isDeepStrictEqual(sent, body))) {
          if (Date.now() > deadline) {
            throw new Error(
              `the storefront was not told ${JSON.stringify(body)}: ${JSON.stringify(posts)}`
            )
          }
          await sleep(100)
        }
      }

      /** The piece's complete details, with this list of what is not included. */
      const detailsExcluding = (excludes: string[]) => ({
        ...completeDetails(piece.image_id),
        whats_included: { items: [{ quantity: 1, item: "saree" }], excludes },
      })

      beforeAll(async () => {
        const passThrough = globalThis.fetch
        spy = jest
          .spyOn(globalThis, "fetch")
          .mockImplementation(async (input: string | URL | Request, init?: RequestInit) => {
            const url = input instanceof Request ? input.url : String(input)
            if (!url.startsWith(storefront)) return passThrough(input, init)
            posts.push({ url, body: JSON.parse(String(init?.body)) })
            if (answer === "down") throw new TypeError("fetch failed")
            return new Response(null, { status: 204 })
          })
        container = getContainer()
        const { publishableKey } = await setupStore(container)
        shopper = { headers: { "x-publishable-api-key": String(publishableKey) } }
        operator = { headers: await signInOperator(container, api) }
        fixture = await catalogFixture(container)
        piece = await createPiece(container, fixture, {
          handle: "revalidate-saree",
          title: "Kantha saree",
          sku: "KANTHA-SAR-001",
          price: 3300,
          stocked: 3,
        })
      })

      beforeEach(async () => {
        answer = "ok"
        await quiet()
      })

      afterAll(() => {
        spy.mockRestore()
      })

      it("tells the storefront's private route, as the shared contract writes it", async () => {
        await api.post(
          `/admin/products/${piece.product_id}`,
          { title: "Kantha saree, edited" },
          operator
        )

        await told(CATALOG)
        expect(posts[0]!.url).toBe(`${storefront}/api/revalidate`)
      })

      it("expires the catalogue when a variant's price changes in the bulk price editor", async () => {
        await api.post(
          `/admin/products/${piece.product_id}/variants/batch`,
          { update: [{ id: piece.variant_id, prices: [{ amount: 3500, currency_code: "inr" }] }] },
          operator
        )

        await told(CATALOG)
      })

      it("expires the catalogue when the stock changes through the inventory routes", async () => {
        await api.post(
          `/admin/inventory-items/${piece.inventory_item_id}/location-levels/${fixture.warehouse_id}`,
          { stocked_quantity: 1 },
          operator
        )

        await told(CATALOG)
      })

      it("expires the catalogue when a category or a collection changes", async () => {
        await api.post(
          `/admin/product-categories/${fixture.category_id}`,
          { description: "Saris and stoles, woven and embroidered." },
          operator
        )
        await told(CATALOG)

        await quiet()
        await api.post(
          `/admin/collections/${fixture.batch_id}`,
          { title: "September batch" },
          operator
        )
        await told(CATALOG)
      })

      it("expires the catalogue when a piece joins a batch from the batch's own page", async () => {
        const { data } = await api.post(
          "/admin/collections",
          { title: "October 2026", handle: "october-2026" },
          operator
        )
        await quiet()

        await api.post(
          `/admin/collections/${data.collection.id}/products`,
          { add: [piece.product_id] },
          operator
        )

        await told(CATALOG)
      })

      // This store's own case: Medusa 2.22.7 emits product.updated here, where 2.21.1 emitted nothing.
      it("expires the catalogue when a piece joins a category from the category's own page", async () => {
        const { data } = await api.post(
          "/admin/product-categories",
          { name: "Baskets", handle: "baskets", is_active: true },
          operator
        )
        await quiet()

        await api.post(
          `/admin/product-categories/${data.product_category.id}/products`,
          { add: [piece.product_id] },
          operator
        )

        await told(CATALOG)
      })

      it("expires the catalogue when a piece leaves or joins the storefront's sales channel", async () => {
        const channel = `/admin/sales-channels/${fixture.storefront_channel_id}/products`

        await api.post(channel, { remove: [piece.product_id] }, operator)
        await told(CATALOG)

        await quiet()
        await api.post(channel, { add: [piece.product_id] }, operator)
        await told(CATALOG)
      })

      // This store's own case (ADR 0194): a card and a piece's page show the price of a sale.
      it("expires the catalogue when a sale is made, changed, ended or deleted as a price list", async () => {
        const { data } = await api.post(
          "/admin/price-lists",
          {
            ...{ title: "Puja sale", description: "Pieces of the season", status: "active" },
            prices: [{ amount: 2500, currency_code: "inr", variant_id: piece.variant_id }],
          },
          operator
        )
        await told(CATALOG)

        const list = `/admin/price-lists/${data.price_list.id}`
        const [price] = (await api.get(`${list}/prices`, operator)).data.prices
        for (const change of [
          () =>
            api.post(
              `${list}/prices/batch`,
              { update: [{ id: price.id, variant_id: piece.variant_id, amount: 2600 }] },
              operator
            ),
          () => api.post(list, { status: "draft" }, operator),
          () => api.post(`${list}/products`, { remove: [piece.product_id] }, operator),
          () => api.delete(list, operator),
        ]) {
          await quiet()
          await change()
          await told(CATALOG)
        }
      })

      it("expires the settings when the store changes", async () => {
        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        const { data: stores } = await query.graph({ entity: "store", fields: ["id", "name"] })

        await api.post(`/admin/stores/${stores[0]!.id}`, { name: stores[0]!.name }, operator)

        await told(SETTINGS)
        expect(bodies()).not.toContainEqual(CATALOG)
      })

      // This store's own case: the storefront keeps the region's id under settings too.
      it("expires the settings when the region changes", async () => {
        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        const { data: regions } = await query.graph({ entity: "region", fields: ["id", "name"] })

        await api.post(`/admin/regions/${regions[0]!.id}`, { name: regions[0]!.name }, operator)

        await told(SETTINGS)
        expect(bodies()).not.toContainEqual(CATALOG)
      })

      describe("the store switches", () => {
        let storeId: string
        let opened: Record<string, unknown>

        /** Saves the store's metadata as Admin's metadata editor does: the whole of it, through the store route. */
        const saveSwitches = (metadata: Record<string, unknown>) =>
          api.post(`/admin/stores/${storeId}`, { metadata }, operator)

        const storefrontRead = async () =>
          (await api.get("/store/storefront", shopper)).data as unknown

        beforeAll(async () => {
          const query = container.resolve(ContainerRegistrationKeys.QUERY)
          const { data: stores } = await query.graph({
            entity: "store",
            fields: ["id", "metadata"],
          })
          storeId = stores[0]!.id
          opened = stores[0]!.metadata as Record<string, unknown>
          expect(opened).toEqual({ v: 3, ordering_paused: false, dispatch_holidays: "" })
        })

        afterEach(async () => {
          await saveSwitches(opened)
        })

        it("expire the settings when the operator pauses ordering with a date, and the storefront reads the pause and the date", async () => {
          await saveSwitches({ ...opened, ordering_paused: true, paused_until: "2026-10-12" })

          await told(SETTINGS)
          expect(bodies()).not.toContainEqual(CATALOG)
          expect(await storefrontRead()).toEqual({
            store: { name: "ArtisanKatha", ordering_paused: true, paused_until: "2026-10-12" },
          })
        })

        it("read as paused with no date while the switches hold none, as setup-store writes them", async () => {
          await saveSwitches({ ...opened, ordering_paused: true })

          await told(SETTINGS)
          expect(await storefrontRead()).toEqual({
            store: { name: "ArtisanKatha", ordering_paused: true, paused_until: null },
          })
        })

        it("read as paused with no date once the operator empties the date's row", async () => {
          await saveSwitches({ ...opened, ordering_paused: true, paused_until: "" })

          await told(SETTINGS)
          expect(await storefrontRead()).toEqual({
            store: { name: "ArtisanKatha", ordering_paused: true, paused_until: null },
          })
        })

        it("read as open once the operator turns the pause off", async () => {
          await saveSwitches({ ...opened, ordering_paused: true, paused_until: "2026-10-12" })
          await told(SETTINGS)
          await quiet()

          await saveSwitches(opened)

          await told(SETTINGS)
          expect(await storefrontRead()).toEqual({
            store: { name: "ArtisanKatha", ordering_paused: false, paused_until: null },
          })
        })
      })

      it("expires the catalogue before a product_details save answers", async () => {
        const { status } = await api.post(
          `/admin/products/${piece.product_id}/details`,
          { details: detailsExcluding(["stand"]) },
          operator
        )

        expect(status).toBe(200)
        expect(bodies()).toContainEqual(CATALOG)
      })

      it("keeps a product_details save when the storefront cannot be reached", async () => {
        answer = "down"

        const { status, data } = await api.post(
          `/admin/products/${piece.product_id}/details`,
          { details: detailsExcluding(["box"]) },
          operator
        )

        expect(status).toBe(200)
        expect(data.details.whats_included.excludes).toEqual(["box"])
        expect(bodies()).toContainEqual(CATALOG)
      })
    })
  },
})
