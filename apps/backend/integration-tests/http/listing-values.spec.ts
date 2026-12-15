import {
  CatalogProductResponse,
  type NewValue,
  type ListingValueDTO,
  type ListingValuesDTO,
  type MaterialClaim,
  type OwnValue,
  type ProductDetailsDTO,
  type ProductDetailsInput,
} from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { createStep, createWorkflow } from "@medusajs/framework/workflows-sdk"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { CATALOG_MODULE } from "../../src/modules/catalog"
import { forgetShownPieces } from "../../src/modules/catalog/load"
import type CatalogModuleService from "../../src/modules/catalog/service"
import { setupStore } from "../../src/scripts/setup-store"
import { addListingValueStep } from "../../src/workflows/catalog/steps/add-listing-value"
import { changeListingValueStep } from "../../src/workflows/catalog/steps/change-listing-value"
import { deleteListingValueStep } from "../../src/workflows/catalog/steps/delete-listing-value"
import { signInOperator } from "../helpers/admin"
import {
  catalogFixture,
  completeDetails,
  createPiece,
  type CatalogFixture,
  type CreatedPiece,
} from "../helpers/catalog"

jest.setTimeout(180_000)

// The values of the store's own (ADR 0122), through the routes Admin calls: a value is added, a
// piece's facts name it, the publish gate and the store's answer read it, and it is renamed,
// retired or deleted. Each case starts from setup-store's store, one piece and no own value.

const SEASONAL = {
  field: "stock_nature",
  words: "Seasonal batch",
  behaves_as: "small_batch",
} satisfies NewValue
const ORDERED = {
  field: "stock_nature",
  words: "Woven to order",
  behaves_as: "made_to_order",
} satisfies NewValue
const PRINTED = {
  field: "making_method",
  words: "Block printed",
  behaves_as: "by_hand",
} satisfies NewValue
const SHOLA = { field: "material", words: "shola pith", claims: [] } satisfies NewValue
const DEPTH = {
  field: "spec",
  words: "Depth",
  unit: "cm",
  is_size: true,
} satisfies NewValue

medusaIntegrationTestRunner({
  moduleName: "listing-values",
  testSuite: ({ api, getContainer }) => {
    describe("the listing values' routes", () => {
      let container: MedusaContainer
      let operator: { headers: Record<string, string> }
      let shopper: { headers: Record<string, string> }
      let fixture: CatalogFixture
      let saree: CreatedPiece

      const ROUTE = "/admin/listing-values"
      const any = { validateStatus: () => true }
      const list = async () =>
        ((await api.get(ROUTE, operator)) as { data: ListingValuesDTO }).data.values
      const add = (value: object) => api.post(ROUTE, value, { ...operator, ...any })
      /** Adds a value and answers the key the store gave it. */
      const added = async (value: NewValue): Promise<OwnValue["key"]> => {
        const { status, data } = await add(value)
        if (status !== 200) throw new Error(`${value.words}: ${status} ${JSON.stringify(data)}`)
        return data.value.key
      }
      const change = (key: string, body: object) =>
        api.post(`${ROUTE}/${key}`, body, { ...operator, ...any })
      const remove = (key: string) => api.delete(`${ROUTE}/${key}`, { ...operator, ...any })

      const save = (facts: ProductDetailsInput, piece = saree) =>
        api.post(
          `/admin/products/${piece.product_id}/details`,
          { details: { ...completeDetails(piece.image_id), ...facts } },
          { ...operator, ...any }
        )
      /** Saves a piece's facts and answers what the facts route answers. */
      const saved = async (facts: ProductDetailsInput): Promise<ProductDetailsDTO> => {
        const { status, data } = await save(facts)
        if (status !== 200) throw new Error(`the save answered ${status}: ${JSON.stringify(data)}`)
        return data
      }
      const pageFacts = async () => {
        const { data } = await api.get("/store/catalog/products/kantha-saree", shopper)
        return CatalogProductResponse.parse(data).facts
      }

      beforeEach(async () => {
        container = getContainer()
        // The suite puts the database back between cases, which no subscriber hears of.
        await forgetShownPieces(container)
        const { publishableKey } = await setupStore(container)
        shopper = { headers: { "x-publishable-api-key": publishableKey } }
        operator = { headers: await signInOperator(container, api) }
        fixture = await catalogFixture(container)
        saree = await createPiece(container, fixture, {
          handle: "kantha-saree",
          title: "Kantha saree",
          sku: "KANTHA-SAR-001",
          price: 3200,
        })
      })

      it("refuse a caller that isn't signed in to Admin", async () => {
        const stranger = { validateStatus: () => true }
        expect((await api.get(ROUTE, stranger)).status).toBe(401)
        expect((await api.post(ROUTE, SHOLA, stranger)).status).toBe(401)
        expect((await api.post(`${ROUTE}/lval_1`, { retired: true }, stranger)).status).toBe(401)
        expect((await api.delete(`${ROUTE}/lval_1`, stranger)).status).toBe(401)
      })

      it("add a value for each fact, and list them in the order they came, with no piece yet", async () => {
        expect(await list()).toEqual([])

        for (const value of [SEASONAL, PRINTED, SHOLA, DEPTH]) await added(value)

        const entry = (value: object) => ({
          ...value,
          key: expect.stringMatching(/^lval_/),
          retired: false,
          pieces: 0,
        })
        expect(await list()).toEqual([SEASONAL, PRINTED, SHOLA, DEPTH].map(entry))
      })

      it("refuse words that are taken or claim what the value doesn't stand behind, in the operator's words", async () => {
        await added(SHOLA)
        const refusals: [object, string][] = [
          [{ ...SHOLA, words: "Shola Pith" }, '"shola pith" is in the list already.'],
          [{ ...SHOLA, words: "Jute" }, '"jute" is in the list already.'],
          [
            { ...SHOLA, words: "eri silk" },
            'These words say "silk", which needs a silk material. Use other words, or add it with that claim word ticked.',
          ],
          [
            { ...SEASONAL, words: "Limited edition" },
            'These words say "Limited edition", which is never allowed in product copy. Use other words.',
          ],
        ]
        for (const [value, message] of refusals) {
          expect(await add(value)).toMatchObject({ status: 400, data: { message } })
        }
        expect(await list()).toHaveLength(1)
      })

      it("refuse a body outside the shared schema", async () => {
        const bodies = [
          {},
          { ...SEASONAL, behaves_as: "by_hand" },
          { ...SHOLA, words: " " },
          { ...SHOLA, words: "shola\0" },
          { ...DEPTH, unit: null },
        ]
        for (const body of bodies) expect((await add(body)).status).toBe(400)
        expect(await list()).toEqual([])
      })

      it("let a piece have them: the gate shows it, and the store answers them in words", async () => {
        const [seasonal, printed, shola, depth] = [
          await added(SEASONAL),
          await added(PRINTED),
          await added(SHOLA),
          await added(DEPTH),
        ]
        const facts = {
          stock_nature: seasonal,
          making_method: printed,
          materials: ["cotton", shola],
          specs: [{ key: depth, value: "12", unit: "cm" }],
        } satisfies ProductDetailsInput

        const answer = await saved(facts)

        expect(answer.details).toMatchObject(facts)
        expect(answer.own_values.map((value) => value.key)).toEqual([
          seasonal,
          printed,
          shola,
          depth,
        ])
        expect(answer.readiness).toMatchObject({ verdict: "shown", blockers: [] })
        expect(await pageFacts()).toMatchObject({
          stock_nature: "small_batch",
          stock_nature_words: "Seasonal batch",
          making_method: "Block printed",
          materials: ["cotton", "shola pith"],
          specs: [{ term: "Depth", value: "12", unit: "cm" }],
        })
        expect((await list()).map((value) => value.pieces)).toEqual([1, 1, 1, 1])
      })

      it("refuse a piece a value the store doesn't have", async () => {
        const { status, data } = await save({ stock_nature: "lval_gone" })
        expect(status).toBe(400)
        expect(data.message).toContain("not a stock_nature the store has")
      })

      it("save a piece with an own nature made to order with no cash and no returns", async () => {
        const ordered = await added(ORDERED)
        const { details } = await saved({
          stock_nature: ordered,
          cod_eligible: true,
          returnable: true,
        })
        expect(details).toMatchObject({ cod_eligible: false, returnable: false })
      })

      it("give every page a value's new words at its next read", async () => {
        const seasonal = await added(SEASONAL)
        await saved({ stock_nature: seasonal })
        expect((await pageFacts()).stock_nature_words).toBe("Seasonal batch")

        const { status, data } = await change(seasonal, { words: " Monsoon  batch " })

        expect(status).toBe(200)
        expect(data.value).toEqual({
          ...SEASONAL,
          key: seasonal,
          words: "Monsoon batch",
          retired: false,
        })
        expect((await pageFacts()).stock_nature_words).toBe("Monsoon batch")
      })

      it("change the words only to words the store would take, and nothing else of a value", async () => {
        const seasonal = await added(SEASONAL)
        await added(ORDERED)
        // A value may keep its own words, in another case.
        expect((await change(seasonal, { words: "Seasonal Batch" })).status).toBe(200)
        expect(await change(seasonal, { words: "woven to order" })).toMatchObject({
          status: 400,
          data: { message: '"Woven to order" is in the list already.' },
        })
        expect((await change(seasonal, { words: "Rare batch" })).status).toBe(400)
        expect((await change(seasonal, { behaves_as: "made_to_order" })).status).toBe(400)
        expect((await change(seasonal, {})).status).toBe(400)
        expect((await change("lval_gone", { retired: true })).status).toBe(404)
        expect(await list()).toMatchObject([{ words: "Seasonal Batch" }, ORDERED])
      })

      it("keep a retired value on the piece that has it, and bring it back", async () => {
        const shola = await added(SHOLA)
        await saved({ materials: [shola] })

        expect((await change(shola, { retired: true })).data.value.retired).toBe(true)

        expect((await pageFacts()).materials).toEqual(["shola pith"])
        // The piece's next save keeps it.
        expect((await saved({ materials: [shola] })).readiness.verdict).toBe("shown")
        expect(await add(SHOLA)).toMatchObject({
          status: 400,
          data: {
            message: '"shola pith" is in the list already, retired. Bring it back instead.',
          },
        })
        expect((await change(shola, { retired: false })).data.value.retired).toBe(false)
      })

      it("delete only a value no piece has, a draft's included", async () => {
        const seasonal = await added(SEASONAL)
        const depth = await added(DEPTH)
        await saved({
          stock_nature: seasonal,
          specs: [
            { key: depth, value: "12", unit: "cm" },
            { key: depth, value: "14", unit: "cm" },
          ],
        })
        await createPiece(container, fixture, {
          handle: "draft-saree",
          title: "Draft saree",
          sku: "KANTHA-SAR-002",
          price: 3200,
          status: "draft",
          details: { stock_nature: seasonal },
        })

        expect(await remove(seasonal)).toMatchObject({
          status: 400,
          data: {
            message: '2 pieces have "Seasonal batch", so it can\'t be deleted. Retire it instead.',
          },
        })
        // A piece that names a value twice is one piece.
        expect((await remove(depth)).data.message).toBe(
          '1 piece has "Depth", so it can\'t be deleted. Retire it instead.'
        )

        await saved({})
        expect(await remove(depth)).toMatchObject({
          status: 200,
          data: { id: depth, object: "listing_value", deleted: true },
        })
        expect((await remove(depth)).status).toBe(404)
        expect((await list()).map((value: ListingValueDTO) => value.key)).toEqual([seasonal])
      })

      it("never delete a value that a save names at the same moment", async () => {
        const shola = await added(SHOLA)

        const [saving, deleting] = await Promise.all([save({ materials: [shola] }), remove(shola)])

        // Whichever came first, the other is refused, and the piece reads whole.
        expect([saving.status, deleting.status].sort()).toEqual([200, 400])
        const { data } = await api.get(`/admin/products/${saree.product_id}/details`, operator)
        expect(data.readiness.verdict).toBe("shown")
        expect(await list()).toHaveLength(saving.status === 200 ? 1 : 0)
      })

      it("leave out a row the rules no longer take, so it hides only the pieces that have it", async () => {
        const shola = await added(SHOLA)
        await added(SEASONAL)
        await saved({ materials: [shola] })
        await createPiece(container, fixture, {
          handle: "plain-saree",
          title: "Plain saree",
          sku: "KANTHA-SAR-002",
          price: 3200,
        })
        // As a claim the code has dropped since would leave the row.
        await container
          .resolve<CatalogModuleService>(CATALOG_MODULE)
          .updateListingValues({ id: shola, claims: ["linen" as MaterialClaim] })
        await forgetShownPieces(container)

        const { data } = await api.get("/store/catalog", shopper)

        expect(data.cards.map((card: { handle: string }) => card.handle)).toEqual(["plain-saree"])
        expect(await list()).toMatchObject([SEASONAL])
      })

      it("put everything back when a later step fails", async () => {
        const seasonal = await added(SEASONAL)
        const fail = createStep("fail", async () => {
          throw new Error("a later step")
        })
        const undone = createWorkflow("undo-listing-values", function () {
          addListingValueStep(SHOLA)
          changeListingValueStep({
            key: seasonal,
            change: { words: "Monsoon batch", retired: true },
          })
          deleteListingValueStep({ key: seasonal })
          fail()
        })

        await expect(undone(container).run()).rejects.toMatchObject({
          message: expect.stringContaining("a later step"),
        })

        expect(await list()).toMatchObject([{ ...SEASONAL, key: seasonal, retired: false }])
      })
    })
  },
})
