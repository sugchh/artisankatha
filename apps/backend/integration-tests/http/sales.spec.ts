import { CatalogProductResponse, CatalogResult, type CatalogResultDTO } from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import {
  convertDraftOrderWorkflow,
  createProductTypesWorkflow,
  updateProductsWorkflow,
} from "@medusajs/medusa/core-flows"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { forgetShownPieces } from "../../src/modules/catalog/load"
import { soldLately } from "../../src/modules/catalog/sales"
import { setupStore } from "../../src/scripts/setup-store"
import { signInOperator } from "../helpers/admin"
import { catalogFixture, createPiece, type CreatedPiece } from "../helpers/catalog"
import { draftOrder, orderPlacer, shipOrder, type OrderPlacer } from "../helpers/orders"
import { standInShiprocket } from "../helpers/shiprocket"
import { accountHolder } from "../helpers/shopper"

jest.setTimeout(240_000)

// The store's own cases for what puts the crafts and the item types in order: the pieces sold in
// the last 90 days, counted from Medusa's own orders. Each order is placed through the checkout's
// routes and changed through Admin's, as the shopper and the operator do it. The stall holds three
// Kantha sarees, two Dokra figurines and one Sabai basket, so with nothing sold Kantha comes first
// and Sabai last. An order asks Shiprocket about its PIN code: the stand-in answers in the process,
// and sends a shipment's calls on to the fake Shiprocket.

standInShiprocket()

medusaIntegrationTestRunner({
  moduleName: "sales",
  testSuite: ({ api, getContainer }) => {
    describe("the crafts and item types, most sold first", () => {
      let container: MedusaContainer
      let key: Record<string, string>
      let admin: { headers: Record<string, string> }
      let regionId: string
      let shopper: Record<string, string>
      let placedCod: OrderPlacer["placedCod"]
      let owl: CreatedPiece
      let basket: CreatedPiece
      let warehouseId: string

      beforeAll(async () => {
        container = getContainer()
        const { publishableKey } = await setupStore(container)
        key = { "x-publishable-api-key": publishableKey }
        admin = { headers: await signInOperator(container, api) }
        regionId = (await api.get("/store/regions", { headers: key })).data.regions[0].id
        ;({ placedCod } = orderPlacer({ api, headers: key, regionId }))
        shopper = await accountHolder(api, key)

        const fixture = await catalogFixture(container)
        warehouseId = fixture.warehouse_id
        const { result: types } = await createProductTypesWorkflow(container).run({
          input: {
            product_types: [
              { value: "Figurine", metadata: { v: 1, sku_code: "FIG", plural: "figurines" } },
              { value: "Basket", metadata: { v: 1, sku_code: "BSK", plural: "baskets" } },
            ],
          },
        })
        const typeId = (value: string) => types.find((type) => type.value === value)!.id
        const piece = (handle: string, sku: string, details: object, type_id?: string) =>
          createPiece(container, fixture, {
            handle,
            title: handle,
            sku,
            price: 400,
            stocked: 9,
            type_id,
            details,
          })
        await piece("kantha-saree", "KANTHA-SAR-001", {})
        await piece("green-kantha-saree", "KANTHA-SAR-002", {})
        await piece("red-kantha-saree", "KANTHA-SAR-003", {})
        const dokra = { craft_key: "dokra", district: "Bankura" }
        owl = await piece("dokra-owl", "DOKRA-FIG-001", dokra, typeId("Figurine"))
        await piece("dokra-horse", "DOKRA-FIG-002", dokra, typeId("Figurine"))
        const sabai = { craft_key: "sabai", district: "Jhargram" }
        basket = await piece("sabai-basket", "SABAI-BSK-001", sabai, typeId("Basket"))
      })

      // The suite puts the database back between cases, which no subscriber hears of.
      beforeEach(() => forgetShownPieces(container))

      // A refused call fails with its body, so a broken step names its cause.
      const operator = async (path: string, body: object = {}) => {
        const { status, data } = await api.post(`/admin${path}`, body, {
          ...admin,
          validateStatus: () => true,
        })
        if (status !== 200) throw new Error(`${path} answered ${status}: ${JSON.stringify(data)}`)
        return data
      }
      const query = () => container.resolve(ContainerRegistrationKeys.QUERY)
      const order = (piece: CreatedPiece, quantity: number) =>
        placedCod([{ piece, quantity }], "700029", shopper)
      const lineOf = async (orderId: string): Promise<string> =>
        (await api.get(`/admin/orders/${orderId}`, admin)).data.order.items[0].id
      const listing = async (): Promise<CatalogResultDTO> =>
        CatalogResult.parse((await api.get("/store/catalog", { headers: key })).data)
      const keysOf = (values: readonly { key: string }[]) => values.map((value) => value.key)
      /** Create shipment, the store's one way to fulfil an order: it books the whole order (ADR 0141). */
      const shipped = async (orderId: string) => {
        const parcel = { weight_g: 2000, length_cm: 30, width_cm: 20, height_cm: 25 }
        const response = await shipOrder(api, admin.headers, orderId, {
          parcel,
          cod_confirmed: true,
        })
        expect(response.status).toBe(200)
      }

      it("puts the craft and the type with the most pieces for sale first while nothing has sold", async () => {
        expect(await soldLately(query())).toEqual({ craft: {}, type: {} })
        const { facets } = await listing()
        expect(keysOf(facets.craft)).toEqual(["kantha", "dokra", "sabai"])
        expect(keysOf(facets.type)).toEqual(["saree", "figurine", "basket"])
      })

      it("puts the most sold first from the moment an order is placed, and counts pieces, not orders", async () => {
        await order(basket, 3)
        await order(owl, 1)
        await order(owl, 1)

        expect(await soldLately(query())).toEqual({
          craft: { sabai: 3, dokra: 2 },
          type: { basket: 3, figurine: 2 },
        })
        const { facets } = await listing()
        // Kantha sold nothing, so its three sarees for sale come after both.
        expect(keysOf(facets.craft)).toEqual(["sabai", "dokra", "kantha"])
        expect(keysOf(facets.type)).toEqual(["basket", "figurine", "saree"])
      })

      it("leaves out an order older than 90 days", async () => {
        const old = await order(basket, 3)
        const recent = await order(owl, 1)
        const DAY = 24 * 60 * 60 * 1000
        const placedAt = (id: string, daysAgo: number) =>
          container
            .resolve(ContainerRegistrationKeys.PG_CONNECTION)
            .raw(`update "order" set created_at = ? where id = ?`, [
              new Date(Date.now() - daysAgo * DAY),
              id,
            ])
        await placedAt(old, 91)
        await placedAt(recent, 89)

        expect(await soldLately(query())).toEqual({ craft: { dokra: 1 }, type: { figurine: 1 } })
      })

      it("leaves out an order the operator cancelled", async () => {
        const cancelled = await order(basket, 3)
        await order(owl, 1)
        await operator(`/orders/${cancelled}/cancel`)

        expect(await soldLately(query())).toEqual({ craft: { dokra: 1 }, type: { figurine: 1 } })
      })

      it("takes off the pieces that came back, whole or damaged, and not one only asked back", async () => {
        const orderId = await order(basket, 5)
        const id = await lineOf(orderId)
        await shipped(orderId)

        const opened = await operator("/returns", { order_id: orderId, location_id: warehouseId })
        const returns = `/returns/${opened.return.id}`
        await operator(`${returns}/request-items`, { items: [{ id, quantity: 3 }] })
        await operator(`${returns}/request`)
        expect((await soldLately(query())).type).toEqual({ basket: 5 })

        await operator(`${returns}/receive`)
        await operator(`${returns}/receive-items`, { items: [{ id, quantity: 2 }] })
        await operator(`${returns}/dismiss-items`, { items: [{ id, quantity: 1 }] })
        await operator(`${returns}/receive/confirm`)

        expect(await soldLately(query())).toEqual({ craft: { sabai: 2 }, type: { basket: 2 } })
      })

      it("still counts a piece the operator unpublished since, for its craft and its type", async () => {
        await order(owl, 4)
        await order(basket, 1)
        await updateProductsWorkflow(container).run({
          input: { selector: { id: owl.product_id }, update: { status: "draft" } },
        })
        await forgetShownPieces(container)

        expect((await soldLately(query())).craft).toEqual({ dokra: 4, sabai: 1 })
        const { facets } = await listing()
        expect(facets.craft.map(({ key, count }) => [key, count])).toEqual([
          ["dokra", 1],
          ["sabai", 1],
          ["kantha", 3],
        ])
      })

      it("leaves out a draft order until it becomes an order", async () => {
        const id = await draftOrder(container, {
          region_id: regionId,
          email: "asha@example.com",
          items: [{ variant_id: basket.variant_id, quantity: 2 }],
        })
        expect(await soldLately(query())).toEqual({ craft: {}, type: {} })

        await convertDraftOrderWorkflow(container).run({ input: { id } })
        expect(await soldLately(query())).toEqual({ craft: { sabai: 2 }, type: { basket: 2 } })
      })

      it("answers no shopper how many sold: only the order of the values leaves the backend", async () => {
        await order(basket, 3)
        const list = await api.get("/store/catalog", { headers: key })
        const page = await api.get("/store/catalog/products/sabai-basket", { headers: key })

        // Nothing beyond the shared contract, which has no place for a sales number.
        expect(CatalogResult.parse(list.data)).toEqual(list.data)
        expect(CatalogProductResponse.parse(page.data)).toEqual(page.data)
        expect(list.data.facets.type[0]).toMatchObject({ key: "basket", count: 1 })
      })

      it("still lists the stall when the orders can't be read, with the most for sale first", async () => {
        await order(basket, 3)
        const orders = jest
          .spyOn(container.resolve(Modules.ORDER), "listOrders")
          .mockRejectedValue(new Error("the orders can't be read"))
        try {
          const { facets, total } = await listing()
          expect(orders).toHaveBeenCalled()
          expect(total).toBe(6)
          expect(keysOf(facets.craft)).toEqual(["kantha", "dokra", "sabai"])
        } finally {
          orders.mockRestore()
        }
      })
    })
  },
})
