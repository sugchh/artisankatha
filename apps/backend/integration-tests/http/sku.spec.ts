import { customerMessage, type CraftHandle } from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { createProductTypesWorkflow } from "@medusajs/medusa/core-flows"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { runSetupStore } from "../../src/scripts/setup-store"
import { upsertProductDetailsWorkflow } from "../../src/workflows/catalog/upsert-product-details"
import {
  catalogFixture,
  completeDetails,
  createPiece,
  readinessOf,
  type CatalogFixture,
  type CreatedPiece,
} from "../helpers/catalog"

jest.setTimeout(180_000)

// The SKU rule at hand entry (04 K.5, K.6; T2.3): the operator creates a
// Pattachitra hand fan with its SKU blank, the readiness read suggests the
// next SKU for the PATT-FAN prefix, and the save through the details
// workflow writes the SKU the operator confirmed or typed. A SKU another
// variant holds is refused by Medusa's own unique index, with the shared
// copy, and the piece keeps the SKU it had.

medusaIntegrationTestRunner({
  moduleName: "sku",
  testSuite: ({ getContainer }) => {
    describe("the suggested SKU and a clash", () => {
      let container: MedusaContainer
      let fixture: CatalogFixture
      let fanTypeId: string
      let live: CreatedPiece

      const readiness = (piece: CreatedPiece) => readinessOf(container, piece.product_id)
      // A hand fan entered by hand: SKU blank, details saved with its craft.
      const createFan = (handle: string, craft_key: CraftHandle = "pattachitra") =>
        createPiece(container, fixture, {
          handle,
          title: "Painted hand fan",
          sku: null,
          type_id: fanTypeId,
          price: 650,
          details: { craft_key },
        })
      // The widget's save: the same details, with the SKU the operator
      // confirmed for a variant, the piece's own unless a test says otherwise.
      const saveSku = (piece: CreatedPiece, sku: string, variantId = piece.variant_id) =>
        upsertProductDetailsWorkflow(container).run({
          input: {
            product_id: piece.product_id,
            details: { ...completeDetails(piece.image_id), craft_key: "pattachitra" },
            variants: [{ id: variantId, sku }],
          },
        })
      const skuCodes = async (piece: CreatedPiece) =>
        ((await readiness(piece))?.blockers ?? [])
          .map((blocker) => blocker.code)
          .filter((code) => code.startsWith("sku_"))

      // The runner restores the database to its state after beforeAll before
      // every test, so the live fan below is the one SKU each test starts with.
      beforeAll(async () => {
        container = getContainer()
        await runSetupStore(container, { appEnv: "test", check: false })
        fixture = await catalogFixture(container)
        const { result: types } = await createProductTypesWorkflow(container).run({
          input: { product_types: [{ value: "Hand fan", metadata: { v: 1, sku_code: "FAN" } }] },
        })
        fanTypeId = types[0]!.id
        live = await createFan("live-fan")
        await saveSku(live, "PATT-FAN-007")
      })

      it("accepts a typed live SKU that keeps the rule and the prefix", async () => {
        const report = await readiness(live)
        expect(await skuCodes(live)).toEqual([])
        expect(report?.sku_suggestions).toEqual([])
      })

      it("suggests PATT-FAN-008 for the next hand fan, one past PATT-FAN-007", async () => {
        const fan = await createFan("next-fan")

        expect((await readiness(fan))?.sku_suggestions).toEqual([
          { variant_id: fan.variant_id, sku: "PATT-FAN-008" },
        ])
        expect(await skuCodes(fan)).toEqual(["sku_missing"])
      })

      it("numbers each prefix on its own, so the first Dokra hand fan is DOKRA-FAN-001", async () => {
        const fan = await createFan("dokra-fan", "dokra")

        expect((await readiness(fan))?.sku_suggestions).toEqual([
          { variant_id: fan.variant_id, sku: "DOKRA-FAN-001" },
        ])
      })

      it("refuses PATT-FAN-007 for another piece with the shared copy, and keeps its SKU blank", async () => {
        const fan = await createFan("clashing-fan")

        await expect(saveSku(fan, "PATT-FAN-007")).rejects.toMatchObject({
          code: "sku_taken",
          message: customerMessage("sku_taken"),
        })
        expect(await skuCodes(fan)).toEqual(["sku_missing"])

        const [suggestion] = (await readiness(fan))?.sku_suggestions ?? []
        await saveSku(fan, suggestion!.sku)
        expect(await skuCodes(fan)).toEqual([])
      })

      it("writes a unique typed SKU off the prefix as typed, and the gate blocks the piece until it is corrected", async () => {
        const fan = await createFan("mistyped-fan")

        await saveSku(fan, "KANTHA-FAN-001")
        expect(await skuCodes(fan)).toEqual(["sku_prefix_mismatch"])
        expect((await readiness(fan))?.sku_suggestions).toEqual([
          { variant_id: fan.variant_id, sku: "PATT-FAN-008" },
        ])
      })

      it("writes SKUs only to the piece's own variants", async () => {
        const fan = await createFan("other-fan")

        await expect(saveSku(fan, "PATT-FAN-009", live.variant_id)).rejects.toMatchObject({
          message: `Variant ${live.variant_id} is not a variant of product ${fan.product_id}`,
        })
        expect((await readiness(live))?.blockers).toEqual([])
      })
    })
  },
})
