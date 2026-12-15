import { CatalogResult, type Readiness } from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { forgetShownPieces } from "../../src/modules/catalog/load"
import { runSetupStore } from "../../src/scripts/setup-store"
import { upsertProductDetailsWorkflow } from "../../src/workflows/catalog/upsert-product-details"
import { signInOperator } from "../helpers/admin"
import {
  catalogFixture,
  completeDetails,
  createPiece,
  eventually,
  readinessOf,
  type CatalogFixture,
  type CreatedPiece,
} from "../helpers/catalog"

jest.setTimeout(180_000)

// The publish gate after publishing (04 D.6, K.3, K.4; T2.2): every piece
// starts shown, then one edit breaks one rule, made the way the operator
// makes it: through the native Admin routes the dashboard calls, or through
// the details workflow the Listing details widget saves with. At the next
// catalogue read the piece has left /store/catalog and its page answers
// 404, with no cache to clear, and its readiness names the rule it breaks.
//
// The old store's file. The backend keeps a copy of the shown pieces (ADR 0110), which Medusa's
// events make it forget, after the Admin route answers, so each check of the catalogue waits up to
// ten seconds for the change to show. A saved fact is the owner's word (ADR 0112), so filling in
// the making method, with no source, is what shows the claimed saree again. The store's own case is
// the piece with no district.

medusaIntegrationTestRunner({
  moduleName: "catalog-gate",
  testSuite: ({ api, getContainer }) => {
    describe("the publish gate after publishing", () => {
      let container: MedusaContainer
      let store: { headers: Record<string, string> }
      let operator: { headers: Record<string, string> }
      let fixture: CatalogFixture
      const pieces: Record<string, CreatedPiece> = {}

      // A refused call fails with its body, so a broken step names its cause.
      const call = async (method: "get" | "post", path: string, config: object, body?: object) => {
        const options = { ...config, validateStatus: () => true }
        const { status, data } =
          method === "get" ? await api.get(path, options) : await api.post(path, body, options)
        if (status !== 200) throw new Error(`${path} answered ${status}: ${JSON.stringify(data)}`)
        return data
      }
      const admin = (path: string, body: object) => call("post", path, operator, body)
      const shownHandles = async () =>
        CatalogResult.parse(await call("get", "/store/catalog", store)).cards.map(
          (card) => card.handle
        )
      const pageStatus = async (handle: string) =>
        (
          await api.get(`/store/catalog/products/${handle}`, {
            ...store,
            validateStatus: () => true,
          })
        ).status
      const readiness = (handle: string): Promise<Readiness | undefined> =>
        readinessOf(container, pieces[handle]!.product_id)
      const expectHidden = (handle: string) =>
        eventually(async () => {
          expect(await shownHandles()).not.toContain(handle)
          expect(await pageStatus(handle)).toBe(404)
        })
      const expectShown = (handle: string) =>
        eventually(async () => expect(await shownHandles()).toContain(handle))

      // One published piece per rule: small-batch pieces, a saree for the
      // claim and a stole for the handle, and one-of-a-kind pieces, each
      // stocked at 1, for the stock rules.
      const SMALL_BATCH = ["claimed-saree", "kantha-stole"]
      const ONE_OF_A_KIND = [
        "overstocked-saree",
        "stocked-elsewhere-saree",
        "second-variant-saree",
        "assorted-saree",
        "backordered-saree",
      ]

      beforeAll(async () => {
        container = getContainer()
        const { publishableKey } = await runSetupStore(container, { appEnv: "test", check: false })
        store = { headers: { "x-publishable-api-key": String(publishableKey) } }
        operator = { headers: await signInOperator(container, api) }
        fixture = await catalogFixture(container)

        pieces["claimed-saree"] = await createPiece(container, fixture, {
          handle: "claimed-saree",
          title: "Indigo Kantha saree",
          sku: "KANTHA-SAR-101",
          price: 3200,
        })
        pieces["kantha-stole"] = await createPiece(container, fixture, {
          handle: "kantha-stole",
          title: "Kāntha stole",
          sku: "KANTHA-SAR-107",
          price: 2400,
        })
        for (const [index, handle] of ONE_OF_A_KIND.entries()) {
          pieces[handle] = await createPiece(container, fixture, {
            handle,
            title: "Kantha saree",
            sku: `KANTHA-SAR-10${index + 2}`,
            price: 1800,
            stocked: 1,
            details: { stock_nature: "one_of_a_kind" },
          })
        }
      })

      // The suite puts the database back between cases, which no subscriber hears of.
      beforeEach(() => forgetShownPieces(container))

      it("serves every piece while it keeps the rules", async () => {
        const handles = await shownHandles()
        for (const handle of [...SMALL_BATCH, ...ONE_OF_A_KIND]) expect(handles).toContain(handle)
      })

      it('hides a piece whose description gains "handmade" without a hand making method, naming the word', async () => {
        const piece = pieces["claimed-saree"]!
        await admin(`/admin/products/${piece.product_id}`, {
          description: "Handmade in Birbhum, in running stitch.",
        })

        await expectHidden("claimed-saree")
        expect(await readiness("claimed-saree")).toMatchObject({
          verdict: "published_but_hidden",
          heading: "Published but hidden from the store",
          blockers: [
            {
              code: "claim_unsupported",
              message: 'The description says "Handmade", which needs a hand making method',
              subject: "description",
            },
          ],
        })

        // Filling in the method, not deleting the word, is what shows it again.
        await upsertProductDetailsWorkflow(container).run({
          input: {
            product_id: piece.product_id,
            details: { ...completeDetails(piece.image_id), making_method: "hand_embroidered" },
          },
        })
        await expectShown("claimed-saree")
      })

      it("hides a piece whose handle gains an accent, as Medusa makes one from an accented title, naming the handle to retype", async () => {
        const piece = pieces["kantha-stole"]!
        await admin(`/admin/products/${piece.product_id}`, { handle: "kāntha-stole" })

        await eventually(async () => {
          const handles = await shownHandles()
          expect(handles).not.toContain("kāntha-stole")
          expect(handles).not.toContain("kantha-stole")
        })
        expect(await readiness("kantha-stole")).toMatchObject({
          verdict: "published_but_hidden",
          heading: "Published but hidden from the store",
          blockers: [
            {
              code: "handle_malformed",
              message:
                "The handle kāntha-stole does not follow lower-case a to z, digits and single hyphens; retype it as kantha-stole",
              subject: "handle",
            },
          ],
        })

        // Retyping the handle in the product form is what shows it again.
        await admin(`/admin/products/${piece.product_id}`, { handle: "kantha-stole" })
        await expectShown("kantha-stole")
        expect(await pageStatus("kantha-stole")).toBe(200)
      })

      it("hides a piece saved with no district, naming it, and shows it once the district is typed", async () => {
        const piece = pieces["kantha-stole"]!
        const save = (district: string | null) =>
          upsertProductDetailsWorkflow(container).run({
            input: {
              product_id: piece.product_id,
              details: { ...completeDetails(piece.image_id), district },
            },
          })
        await save(null)

        await expectHidden("kantha-stole")
        expect(await readiness("kantha-stole")).toMatchObject({
          verdict: "published_but_hidden",
          blockers: [{ code: "district_missing", message: "The district is not set" }],
        })

        await save("Birbhum")
        await expectShown("kantha-stole")
      })

      it("hides a one-of-a-kind piece raised to 3 in stock at the warehouse", async () => {
        const piece = pieces["overstocked-saree"]!
        await admin(
          `/admin/inventory-items/${piece.inventory_item_id}/location-levels/${fixture.warehouse_id}`,
          { stocked_quantity: 3 }
        )

        await expectHidden("overstocked-saree")
        expect((await readiness("overstocked-saree"))?.blockers).toEqual([
          {
            code: "one_of_a_kind_overstocked",
            message: "A one-of-a-kind piece has 3 in stock; it can have at most 1",
          },
        ])
      })

      it("hides a one-of-a-kind piece given stock at a second location, to 3 in all", async () => {
        const piece = pieces["stocked-elsewhere-saree"]!
        const { stock_location } = await admin("/admin/stock-locations", { name: "Owner's home" })
        // Medusa's own route that makes a level: stock at the new location.
        await admin(`/admin/inventory-items/${piece.inventory_item_id}/location-levels`, {
          location_id: stock_location.id,
          stocked_quantity: 2,
        })

        await expectHidden("stocked-elsewhere-saree")
        expect((await readiness("stocked-elsewhere-saree"))?.blockers).toEqual([
          {
            code: "one_of_a_kind_overstocked",
            message: "A one-of-a-kind piece has 3 in stock; it can have at most 1",
          },
        ])
      })

      it("hides a one-of-a-kind piece given a second variant", async () => {
        const piece = pieces["second-variant-saree"]!
        await admin(`/admin/products/${piece.product_id}/variants`, {
          title: "Large",
          sku: "KANTHA-SAR-199",
          manage_inventory: true,
          allow_backorder: false,
          weight: 600,
          length: 12,
          height: 18,
          width: 10,
          prices: [{ amount: 2400, currency_code: "inr" }],
        })
        // The new variant is stocked at the warehouse, with none on hand, so
        // the variant count is the only rule it breaks.
        const { data: variants } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "product_variant",
          fields: ["inventory_items.inventory_item_id"],
          filters: { sku: "KANTHA-SAR-199" },
        })
        const inventoryItemId = variants[0]?.inventory_items?.[0]?.inventory_item_id
        await admin(`/admin/inventory-items/${inventoryItemId}/location-levels`, {
          location_id: fixture.warehouse_id,
          stocked_quantity: 0,
        })

        await expectHidden("second-variant-saree")
        expect((await readiness("second-variant-saree"))?.blockers).toEqual([
          {
            code: "one_of_a_kind_variants",
            message: "A one-of-a-kind piece has 2 variants; it needs exactly one",
          },
        ])
      })

      it("hides a one-of-a-kind piece re-saved as assorted, with the assorted note", async () => {
        const piece = pieces["assorted-saree"]!
        await upsertProductDetailsWorkflow(container).run({
          input: {
            product_id: piece.product_id,
            details: {
              ...completeDetails(piece.image_id),
              stock_nature: "one_of_a_kind",
              is_assorted: true,
              assorted_note: "One saree, design chosen by us",
            },
          },
        })

        await expectHidden("assorted-saree")
        expect((await readiness("assorted-saree"))?.blockers).toEqual([
          {
            code: "one_of_a_kind_assorted",
            message: "A one-of-a-kind piece cannot be an assorted design",
          },
        ])
      })

      it("hides a one-of-a-kind piece whose variant turns on backorders", async () => {
        const piece = pieces["backordered-saree"]!
        await admin(`/admin/products/${piece.product_id}/variants/${piece.variant_id}`, {
          allow_backorder: true,
        })

        await expectHidden("backordered-saree")
        expect((await readiness("backordered-saree"))?.blockers).toEqual([
          {
            code: "backorders_on",
            message: "Variant KANTHA-SAR-106 allows backorders",
            subject: piece.variant_id,
          },
        ])
      })
    })
  },
})
