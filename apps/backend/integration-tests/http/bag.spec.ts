import { customerMessage } from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { updateInventoryLevelsWorkflow } from "@medusajs/medusa/core-flows"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { setupStore } from "../../src/scripts/setup-store"
import {
  catalogFixture,
  createPiece,
  type CatalogFixture,
  type CreatedPiece,
} from "../helpers/catalog"

jest.setTimeout(180_000)

// The bag over Medusa's own cart routes (04 T5.2, D.3; 03 §5.1), at the HTTP
// seam the storefront's server action calls, with the publishable key
// setup-store prints. Medusa's own add-to-cart check is the one stock rule a
// bag meets: a quantity above stock is refused with 400
// `insufficient_inventory`, in the shared copy, and nothing else guards the
// route. A bag starts with its first piece in the request that creates the
// cart, under the same check, so a refused start leaves no cart behind. A
// line's quantity changes under that check too (03 §5.1 step 5), and a
// removal answers the cart that is left, which the bag page's actions read
// (T5.3). A bag reserves nothing (binding fact 7): two shoppers hold the same
// one-of-a-kind piece in their bags and the inventory carries no reservation;
// the hold begins with a payment attempt (M6).

medusaIntegrationTestRunner({
  moduleName: "bag",
  testSuite: ({ api, getContainer }) => {
    describe("a piece in a bag", () => {
      let container: MedusaContainer
      let headers: { headers: Record<string, string> }
      let regionId: string
      let fixture: CatalogFixture
      let stole: CreatedPiece

      const createBag = async (): Promise<string> => {
        const { data } = await api.post("/store/carts", { region_id: regionId }, headers)
        return data.cart.id
      }
      const add = (cartId: string, quantity = 1) =>
        api.post(
          `/store/carts/${cartId}/line-items?fields=id,items.variant_id,items.quantity`,
          { variant_id: stole.variant_id, quantity },
          { ...headers, validateStatus: () => true }
        )

      beforeAll(async () => {
        container = getContainer()
        const { publishableKey } = await setupStore(container)
        headers = { headers: { "x-publishable-api-key": String(publishableKey) } }
        const { data: regions } = await container
          .resolve(ContainerRegistrationKeys.QUERY)
          .graph({ entity: "region", fields: ["id"] })
        regionId = regions[0]!.id

        // The one-of-a-kind piece: one in stock.
        fixture = await catalogFixture(container)
        stole = await createPiece(container, fixture, {
          handle: "kantha-stole-indigo",
          title: "Kantha stole, indigo",
          sku: "KANTHA-SAR-001",
          price: 3200,
          stocked: 1,
          details: { stock_nature: "one_of_a_kind" },
        })
      })

      it("refuses a second copy of a quantity-1 piece with 400 insufficient_inventory, in the shared copy", async () => {
        const bag = await createBag()

        const first = await add(bag)
        expect(first.status).toBe(200)
        expect(first.data.cart.items).toEqual([
          expect.objectContaining({ variant_id: stole.variant_id, quantity: 1 }),
        ])

        const second = await add(bag)
        expect(second.status).toBe(400)
        expect(second.data).toMatchObject({
          code: "insufficient_inventory",
          message: customerMessage("insufficient_inventory"),
        })

        // The refusal changed nothing: the bag still holds the one piece.
        const { data } = await api.get(
          `/store/carts/${bag}?fields=id,items.variant_id,items.quantity`,
          headers
        )
        expect(data.cart.items).toEqual([
          expect.objectContaining({ variant_id: stole.variant_id, quantity: 1 }),
        ])
      })

      it("starts a bag with its first piece in one request, and a start beyond stock is refused the same way and leaves no cart", async () => {
        const start = (quantity: number) =>
          api.post(
            "/store/carts?fields=id,items.variant_id,items.quantity",
            { region_id: regionId, items: [{ variant_id: stole.variant_id, quantity }] },
            { ...headers, validateStatus: () => true }
          )
        const carts = async () =>
          (
            await container
              .resolve(ContainerRegistrationKeys.QUERY)
              .graph({ entity: "cart", fields: ["id"] })
          ).data.length

        const started = await start(1)
        expect(started.status).toBe(200)
        expect(started.data.cart.items).toEqual([
          expect.objectContaining({ variant_id: stole.variant_id, quantity: 1 }),
        ])

        const before = await carts()
        const refused = await start(2)
        expect(refused.status).toBe(400)
        expect(refused.data).toMatchObject({
          code: "insufficient_inventory",
          message: customerMessage("insufficient_inventory"),
        })
        expect(await carts()).toBe(before)
      })

      it("meets the same stock check when a line's quantity changes, and answers a removal with the bag that is left", async () => {
        // A batch of three, so a line can hold more than one.
        const basket = await createPiece(container, fixture, {
          handle: "sabai-basket-round",
          title: "Sabai basket, round",
          sku: "SABAI-BSK-001",
          price: 1250,
          stocked: 3,
          details: { stock_nature: "small_batch" },
        })
        const fields = "id,item_total,items.id,items.variant_id,items.quantity,items.total"
        const { data: started } = await api.post(
          `/store/carts?fields=${fields}`,
          { region_id: regionId, items: [{ variant_id: basket.variant_id, quantity: 2 }] },
          headers
        )
        const bag = started.cart.id
        const line = started.cart.items[0].id
        const setQuantity = (quantity: number) =>
          api.post(
            `/store/carts/${bag}/line-items/${line}?fields=${fields}`,
            { quantity },
            { ...headers, validateStatus: () => true }
          )

        const raised = await setQuantity(3)
        expect(raised.status).toBe(200)
        expect(raised.data.cart).toMatchObject({
          item_total: 3750,
          items: [{ id: line, variant_id: basket.variant_id, quantity: 3, total: 3750 }],
        })

        const refused = await setQuantity(4)
        expect(refused.status).toBe(400)
        expect(refused.data).toMatchObject({
          code: "insufficient_inventory",
          message: customerMessage("insufficient_inventory"),
        })

        // Two of the three sell elsewhere: the line now holds more than is
        // left. A quantity still above stock is refused, so the bag page's
        // minus asks for what is left, which goes through.
        await updateInventoryLevelsWorkflow(container).run({
          input: {
            updates: [
              {
                inventory_item_id: basket.inventory_item_id,
                location_id: fixture.warehouse_id,
                stocked_quantity: 1,
              },
            ],
          },
        })
        const stillAbove = await setQuantity(2)
        expect(stillAbove.status).toBe(400)
        expect(stillAbove.data).toMatchObject({ code: "insufficient_inventory" })

        const lowered = await setQuantity(1)
        expect(lowered.status).toBe(200)
        expect(lowered.data.cart).toMatchObject({ item_total: 1250, items: [{ quantity: 1 }] })

        // The removal's answer carries the cart as `parent`, with the same paths.
        const removed = await api.delete(
          `/store/carts/${bag}/line-items/${line}?fields=${fields}`,
          headers
        )
        expect(removed.status).toBe(200)
        expect(removed.data).toMatchObject({
          id: line,
          deleted: true,
          parent: { id: bag, item_total: 0, items: [] },
        })
      })

      // The store's own (ADR 0195): Medusa takes any number above nought and rounds it, so a part of a
      // piece can become a line of none, whose total no checkout can count.
      it("takes whole pieces alone, one or more, wherever a request says how many", async () => {
        const { variant_id } = await createPiece(container, fixture, {
          ...{ handle: "date-palm-basket", title: "Date palm basket", sku: "PALM-BSK-001" },
          ...{ price: 950, stocked: 20 },
        })
        const answered = { ...headers, validateStatus: () => true }
        const open = (...quantities: number[]) => {
          const items = quantities.map((quantity) => ({ variant_id, quantity }))
          const path = "/store/carts?fields=id,items.id,items.quantity"
          return api.post(path, { region_id: regionId, items }, answered)
        }
        const { cart } = (await open(2)).data
        const lines = `/store/carts/${cart.id}/line-items`

        for (const quantity of [0.4, 1.5, 0]) {
          const tries = [
            await open(1, quantity),
            await api.post(lines, { variant_id, quantity }, answered),
            await api.post(`${lines}/${cart.items[0].id}`, { quantity }, answered),
          ]
          expect(tries.map(({ status }) => status)).toEqual([400, 400, 400])
        }
        const { data } = await api.get(`/store/carts/${cart.id}?fields=items.quantity`, headers)
        expect(data.cart.items).toEqual([expect.objectContaining({ quantity: 2 })])
      })

      it("lets two bags hold the same piece and creates zero reservations", async () => {
        const [mine, theirs] = [await createBag(), await createBag()]

        expect((await add(mine)).status).toBe(200)
        expect((await add(theirs)).status).toBe(200)

        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        const { data: reservations } = await query.graph({
          entity: "reservation",
          fields: ["id"],
        })
        expect(reservations).toEqual([])
        const { data: levels } = await query.graph({
          entity: "inventory_level",
          fields: ["stocked_quantity", "reserved_quantity"],
          filters: { inventory_item_id: stole.inventory_item_id },
        })
        expect(levels).toEqual([
          expect.objectContaining({ stocked_quantity: 1, reserved_quantity: 0 }),
        ])
      })
    })
  },
})
