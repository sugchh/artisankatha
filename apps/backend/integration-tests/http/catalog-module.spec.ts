import { ProductDetailsV1, type ProductDetailsInput } from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { deleteProductsWorkflow } from "@medusajs/medusa/core-flows"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import type CatalogModuleService from "../../src/modules/catalog/service"
import { setupStore } from "../../src/scripts/setup-store"
import { catalogFixture, createPiece } from "../helpers/catalog"

jest.setTimeout(120 * 1000)

// The store's own catalog module: a piece's facts in a table of their own, joined to Medusa's
// product by a link (ADR 0109). The test names the module "catalog" itself, not through its
// constant: the container resolves the module by that name, and the link's table is named after
// it, so a new name would leave every saved link behind.

medusaIntegrationTestRunner({
  moduleName: "catalog-module",
  testSuite: ({ getContainer }) => {
    let container: MedusaContainer
    let productId: string

    beforeEach(async () => {
      container = getContainer()
      await setupStore(container)
      const piece = await createPiece(container, await catalogFixture(container), {
        handle: "kantha-stole",
        title: "Kantha stole",
        sku: "AK-TX-0001",
        price: 2400,
        stocked: 1,
        details: null,
      })
      productId = piece.product_id
    })

    const catalog = () => container.resolve<CatalogModuleService>("catalog")

    /**
     * Checks the piece's facts, saves them and joins them to the piece, as the facts workflow does.
     */
    async function saveFacts(facts: ProductDetailsInput) {
      const checked = ProductDetailsV1.parse(facts)
      const details = await catalog().createProductDetails({ product_id: productId, ...checked })
      await container.resolve(ContainerRegistrationKeys.LINK).create({
        [Modules.PRODUCT]: { product_id: productId },
        catalog: { product_details_id: details.id },
      })
      return details
    }

    it("keeps a piece's facts in their own table, and Query reads them through the piece", async () => {
      await saveFacts({
        state_code: "in-wb",
        district: "Birbhum",
        cluster: "Nanoor",
        stock_nature: "small_batch",
        dispatch_days_min: 2,
        dispatch_days_max: 4,
      })

      const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
        entity: "product",
        fields: ["id", "product_details.*"],
        filters: { id: productId },
      })

      expect(data[0]?.product_details).toMatchObject({
        product_id: productId,
        state_code: "in-wb",
        district: "Birbhum",
        cluster: "Nanoor",
        stock_nature: "small_batch",
        dispatch_days_min: 2,
        dispatch_days_max: 4,
        cod_eligible: true,
        returnable: true,
      })
    })

    it("starts a new row where the shared schema starts", async () => {
      const row = await catalog().createProductDetails({ product_id: productId })

      expect(row).toMatchObject(ProductDetailsV1.parse({}))
    })

    it("keeps one row of facts for a piece", async () => {
      await saveFacts({})

      await expect(catalog().createProductDetails({ product_id: productId })).rejects.toThrow(
        "already exists"
      )
    })

    it("refuses a stock nature the shared list doesn't have", async () => {
      await expect(
        catalog().createProductDetails({ product_id: productId, stock_nature: "bespoke" })
      ).rejects.toThrow("product_details_stock_nature_check")
    })

    it("refuses a making method the shared list doesn't have, and takes an own value's id for either", async () => {
      await expect(
        catalog().createProductDetails({ product_id: productId, making_method: "bespoke" })
      ).rejects.toThrow("product_details_making_method_check")
      await expect(
        catalog().createProductDetails({
          product_id: productId,
          stock_nature: "lval_seasonal",
          making_method: "lval_jamdani",
        })
      ).resolves.toMatchObject({ stock_nature: "lval_seasonal", making_method: "lval_jamdani" })
    })

    it("refuses a piece made to order that still takes cash or returns", async () => {
      await expect(
        catalog().createProductDetails({ product_id: productId, stock_nature: "made_to_order" })
      ).rejects.toThrow("product_details_made_to_order_check")
    })

    it("deletes a piece's facts with the piece", async () => {
      await saveFacts({ stock_nature: "one_of_a_kind" })

      await deleteProductsWorkflow(container).run({ input: { ids: [productId] } })

      expect(await catalog().listProductDetails({ product_id: productId })).toEqual([])
    })
  },
})
