import { customerMessage, type ProductDetailsDTO } from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { createProductTypesWorkflow, updateProductsWorkflow } from "@medusajs/medusa/core-flows"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import ProductDetailsLink from "../../src/links/product-details"
import { CATALOG_MODULE } from "../../src/modules/catalog"
import type CatalogModuleService from "../../src/modules/catalog/service"
import { runSetupStore } from "../../src/scripts/setup-store"
import { upsertProductDetailsWorkflow } from "../../src/workflows/catalog/upsert-product-details"
import { signInOperator } from "../helpers/admin"
import {
  catalogFixture,
  completeDetails,
  createPiece,
  type CatalogFixture,
  type CreatedPiece,
} from "../helpers/catalog"

jest.setTimeout(180_000)

// The Listing details route (04 D.3, D.6, D.8; K.5; T2.5): the one Admin
// route the widget reads and saves through. Every read and save answers the
// saved facts and the readiness with the suggested SKU, so the panel never
// needs a second call; a published piece that fails the gate reads
// "Published but hidden from the store" with its blockers. The operator
// here is signed in with the bearer token the dashboard's own sign-in
// returns; a caller without one is refused by Medusa's Admin authentication.
//
// The old store's file, with the store's own cases at its end (ADR 0111). The answer has no
// readiness and no photographs until the publish gate (slice 32), and the facts have no craft
// until the craft pages (slice 41), so the old cases that read them wait. A saved fact is the
// owner's word (ADR 0112), so the lines that gave the craft a source are gone.

medusaIntegrationTestRunner({
  moduleName: "product-details",
  testSuite: ({ api, getContainer }) => {
    describe("GET and POST /admin/products/:id/details", () => {
      let container: MedusaContainer
      let operator: { headers: Record<string, string> }
      let fixture: CatalogFixture
      let fanTypeId: string
      let fan: CreatedPiece

      const path = (piece: CreatedPiece | string) =>
        `/admin/products/${typeof piece === "string" ? piece : piece.product_id}/details`
      const read = (piece: CreatedPiece | string, config: object = operator) =>
        api.get(path(piece), { ...config, validateStatus: () => true })
      const save = (piece: CreatedPiece | string, body: object, config: object = operator) =>
        api.post(path(piece), body, { ...config, validateStatus: () => true })
      const blockerCodes = (dto: ProductDetailsDTO) =>
        // @ts-expect-error slice 32 brings the readiness
        dto.readiness.blockers.map((b: { code: string }) => b.code)

      // A Pattachitra hand fan entered by hand as K.5 step 1 asks: created
      // natively with its SKU blank, stocked at the warehouse, in the
      // storefront channel, and with no listing details yet.
      const createFan = (handle: string, status: "draft" | "published" = "draft") =>
        createPiece(container, fixture, {
          handle,
          title: "Painted hand fan",
          sku: null,
          type_id: fanTypeId,
          price: 650,
          status,
          details: null,
        })
      const fanDetails = (piece: CreatedPiece) => ({
        ...completeDetails(piece.image_id),
        craft_key: "pattachitra",
        is_assorted: true,
        assorted_note:
          "Each fan is painted by hand, so the one you receive differs from the photo.",
        whats_included: { items: [{ quantity: 1, item: "hand fan" }], excludes: ["stand"] },
      })

      beforeAll(async () => {
        container = getContainer()
        await runSetupStore(container, { appEnv: "test", check: false })
        operator = { headers: await signInOperator(container, api) }
        fixture = await catalogFixture(container)
        const { result: types } = await createProductTypesWorkflow(container).run({
          input: { product_types: [{ value: "Hand fan", metadata: { v: 1, sku_code: "FAN" } }] },
        })
        fanTypeId = types[0]!.id
        fan = await createFan("patt-fan")
      })

      it("refuses a caller that is not signed in to Admin", async () => {
        expect((await read(fan, {})).status).toBe(401)
        expect((await save(fan, { details: fanDetails(fan) }, {})).status).toBe(401)
      })

      it.skip("slice 32: reads a piece entered by hand, before any details, as not ready with what is missing", async () => {
        const { status, data } = await read(fan)

        expect(status).toBe(200)
        const dto = data as ProductDetailsDTO
        expect(dto.product_id).toBe(fan.product_id)
        // The widget's variants and photographs come from this answer, not
        // from the dashboard's product query, which leaves variants out.
        expect(dto.variants).toEqual([{ id: fan.variant_id, title: "One size", sku: null }])
        // @ts-expect-error slice 32 brings the photographs
        expect(dto.images).toEqual([
          { id: fan.image_id, url: "https://media.example/patt-fan-1.webp" },
        ])
        expect(dto.details).toBeNull()
        // @ts-expect-error slice 32 brings the readiness
        expect(dto.readiness.verdict).toBe("not_ready")
        // @ts-expect-error slice 32 brings the readiness
        expect(dto.readiness.heading).toBe("Not ready to publish")
        expect(blockerCodes(dto)).toEqual(
          expect.arrayContaining(["details_missing", "sku_missing"])
        )
        // No craft yet, so no prefix to suggest a SKU with.
        // @ts-expect-error slice 32 brings the readiness
        expect(dto.readiness.sku_suggestions).toEqual([])
      })

      it.skip("slice 41: saves the facts, answers them with the readiness, and suggests the first PATT-FAN SKU", async () => {
        const { status, data } = await save(fan, { details: fanDetails(fan) })

        expect(status).toBe(200)
        const dto = data as ProductDetailsDTO
        expect(dto.details).toMatchObject({
          craft_key: "pattachitra",
          is_assorted: true,
          whats_included: { items: [{ quantity: 1, item: "hand fan" }], excludes: ["stand"] },
        })
        expect(blockerCodes(dto)).toEqual(["sku_missing"])
        // @ts-expect-error slice 32 brings the readiness
        expect(dto.readiness.sku_suggestions).toEqual([
          { variant_id: fan.variant_id, sku: "PATT-FAN-001" },
        ])
        // A second read answers the same, from the saved row.
        expect(((await read(fan)).data as ProductDetailsDTO).details).toEqual(dto.details)
      })

      it.skip("slice 41: writes the SKU the operator confirmed, after which the draft is ready to publish", async () => {
        const { status, data } = await save(fan, {
          details: fanDetails(fan),
          variants: [{ id: fan.variant_id, sku: "PATT-FAN-001" }],
        })

        expect(status).toBe(200)
        const dto = data as ProductDetailsDTO
        // @ts-expect-error slice 32 brings the readiness
        expect(dto.readiness.blockers).toEqual([])
        // @ts-expect-error slice 32 brings the readiness
        expect(dto.readiness.verdict).toBe("ready_to_publish")
        // @ts-expect-error slice 32 brings the readiness
        expect(dto.readiness.sku_suggestions).toEqual([])
      })

      it.skip("slice 41: reads a published piece with an unsourced handmade claim as published but hidden, naming the word", async () => {
        const published = await createFan("handmade-fan", "published")
        await updateProductsWorkflow(container).run({
          input: {
            selector: { id: published.product_id },
            update: { description: "A handmade palm-leaf fan, painted in the Pattachitra style." },
          },
        })

        const { data } = await save(published, {
          details: fanDetails(published),
          variants: [{ id: published.variant_id, sku: "PATT-FAN-002" }],
        })

        const dto = data as ProductDetailsDTO
        // @ts-expect-error slice 32 brings the readiness
        expect(dto.readiness.verdict).toBe("published_but_hidden")
        // @ts-expect-error slice 32 brings the readiness
        expect(dto.readiness.heading).toBe("Published but hidden from the store")
        // @ts-expect-error slice 32 brings the readiness
        expect(dto.readiness.blockers).toEqual([
          expect.objectContaining({
            code: "claim_unsupported",
            subject: "description",
            word: "handmade",
            message: expect.stringContaining('"handmade"'),
          }),
        ])
      })

      it("refuses a SKU another piece holds with the shared copy, and saves nothing", async () => {
        const other = await createFan("other-fan")
        await save(fan, {
          details: fanDetails(fan),
          variants: [{ id: fan.variant_id, sku: "PATT-FAN-001" }],
        })

        const { status, data } = await save(other, {
          details: fanDetails(other),
          variants: [{ id: other.variant_id, sku: "PATT-FAN-001" }],
        })

        expect(status).toBe(409)
        expect(data).toMatchObject({ code: "sku_taken", message: customerMessage("sku_taken") })
        expect(((await read(other)).data as ProductDetailsDTO).details).toBeNull()
      })

      it.skip("slice 41: refuses details the shared schema does not accept", async () => {
        const { status, data } = await save(fan, {
          details: { ...fanDetails(fan), craft_key: "not-a-craft" },
        })

        expect(status).toBe(400)
        expect(JSON.stringify(data)).toContain("craft_key")
        expect(((await read(fan)).data as ProductDetailsDTO).details).toBeNull()
      })

      it("answers 404 for a product that does not exist, and creates no details for it", async () => {
        expect((await read("prod_missing")).status).toBe(404)
        expect((await save("prod_missing", { details: fanDetails(fan) })).status).toBe(404)
        const catalog = container.resolve<CatalogModuleService>(CATALOG_MODULE)
        expect(await catalog.listProductDetails({ product_id: "prod_missing" })).toEqual([])
      })

      // The store's own cases, for the route as lesson 104 brings it (ADR 0111): the five facts the
      // schema has so far, a piece's variants and their SKUs, and the steps a refused save undoes.
      const facts = async (piece: CreatedPiece) =>
        ((await read(piece)).data as ProductDetailsDTO).details
      const madeToOrder = {
        stock_nature: "made_to_order",
        dispatch_days_min: 21,
        dispatch_days_max: 28,
      }

      it("undoes a new row and its link when the SKU step refuses, run without the route", async () => {
        const other = await createFan("other-fan")
        const skuOf = (piece: CreatedPiece, sku: string) => [{ id: piece.variant_id, sku }]
        await upsertProductDetailsWorkflow(container).run({
          input: {
            product_id: other.product_id,
            details: {},
            variants: skuOf(other, "PATT-FAN-001"),
          },
        })

        const run = upsertProductDetailsWorkflow(container).run({
          input: { product_id: fan.product_id, details: {}, variants: skuOf(fan, "PATT-FAN-001") },
        })

        await expect(run).rejects.toMatchObject({ message: customerMessage("sku_taken") })
        const catalog = container.resolve<CatalogModuleService>(CATALOG_MODULE)
        expect(await catalog.listProductDetails({ product_id: fan.product_id })).toEqual([])
        const { data: links } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: ProductDetailsLink.entryPoint,
          fields: ["product_id"],
          filters: { product_id: fan.product_id },
        })
        expect(links).toEqual([])
      })

      it("reads a piece entered by hand before any facts: its variant with a blank SKU, and no facts", async () => {
        const { status, data } = await read(fan)

        expect(status).toBe(200)
        expect(data).toEqual({
          product_id: fan.product_id,
          variants: [{ id: fan.variant_id, title: "One size", sku: null }],
          details: null,
        })
      })

      it("saves the facts through the schema, keeps one row across saves, and reads them back", async () => {
        const first = await save(fan, { details: { ...madeToOrder, cod_eligible: true } })
        const second = await save(fan, { details: { ...madeToOrder, dispatch_days_max: 30 } })

        expect(first.status).toBe(200)
        // The schema turns cash and returns off for a piece made to order, whatever the save sent.
        expect((first.data as ProductDetailsDTO).details).toMatchObject({
          ...madeToOrder,
          cod_eligible: false,
          returnable: false,
        })
        expect(second.status).toBe(200)
        expect(await facts(fan)).toMatchObject({ dispatch_days_max: 30 })
        const catalog = container.resolve<CatalogModuleService>(CATALOG_MODULE)
        expect(await catalog.listProductDetails({ product_id: fan.product_id })).toHaveLength(1)
      })

      it("writes the SKU the operator set, and refuses a variant of another piece with 400", async () => {
        const other = await createFan("other-fan")

        const set = await save(fan, {
          details: {},
          variants: [{ id: fan.variant_id, sku: "PATT-FAN-001" }],
        })
        const foreign = await save(fan, {
          details: {},
          variants: [{ id: other.variant_id, sku: "PATT-FAN-002" }],
        })

        expect(set.status).toBe(200)
        expect((set.data as ProductDetailsDTO).variants).toEqual([
          { id: fan.variant_id, title: "One size", sku: "PATT-FAN-001" },
        ])
        expect(foreign.status).toBe(400)
        expect(((await read(other)).data as ProductDetailsDTO).variants[0]?.sku).toBeNull()
      })

      it("puts the earlier facts back when a later step refuses the SKU", async () => {
        const other = await createFan("other-fan")
        await save(other, {
          details: {},
          variants: [{ id: other.variant_id, sku: "PATT-FAN-001" }],
        })
        await save(fan, { details: { stock_nature: "one_of_a_kind" } })

        const refused = await save(fan, {
          details: madeToOrder,
          variants: [{ id: fan.variant_id, sku: "PATT-FAN-001" }],
        })

        expect(refused.status).toBe(409)
        expect(await facts(fan)).toMatchObject({
          stock_nature: "one_of_a_kind",
          dispatch_days_min: null,
          dispatch_days_max: null,
          cod_eligible: true,
        })
      })

      it("refuses a stranger before it reads the body, and a NUL or a fact off the list with 400", async () => {
        const stranger = await save(fan, {}, {})
        const nul = await save(fan, {
          details: {},
          variants: [{ id: fan.variant_id, sku: "PATT\u0000FAN" }],
        })
        const offList = await save(fan, { details: { stock_nature: "rented" } })

        expect(stranger.status).toBe(401)
        expect(nul.status).toBe(400)
        expect((await read("prod%00missing")).status).toBe(400)
        expect(offList.status).toBe(400)
        expect(JSON.stringify(offList.data)).toContain("stock_nature")
        expect(await facts(fan)).toBeNull()
      })
    })
  },
})
