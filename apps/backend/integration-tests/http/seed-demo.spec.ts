import { rm } from "node:fs/promises"
import path from "node:path"

import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { loadPieces, loadShownPieces } from "../../src/modules/catalog/load"
import seedDemo from "../../src/scripts/seed-demo"
import { snapshot } from "../helpers/snapshot"

jest.setTimeout(300_000)

// The store's own cases for the demo seed (ADR 0114): every one of the old store's 73 pieces passes
// the publish gate, with its facts, its SKUs, its parcel and its HS code, and a second run changes
// nothing. The old seed.spec.ts comes with the seed made right (slice 34). The seed uploads each
// photograph into the backend's static folder, so the file takes them away again at its end.

/** What the seed writes of the catalogue, with the links between the records. */
const CATALOGUE = [
  ["product", ["*", "images.*", "type.id", "categories.id", "sales_channels.id"]],
  ["product_variant", ["*", "options.*", "prices.*", "inventory_items.inventory_item_id"]],
  ["product_type", ["*"]],
  ["product_category", ["*"]],
  ["product_details", ["*"]],
  ["inventory_level", ["*"]],
] as const

/** What the second case reads of a seeded piece. */
type SeededRow = Readonly<{
  handle: string
  hs_code: string | null
  variants: readonly Readonly<{ sku: string | null; weight: number | null }>[]
  product_details: Readonly<Record<string, unknown>> | null
}>

medusaIntegrationTestRunner({
  moduleName: "seed-demo",
  testSuite: ({ getContainer }) => {
    describe("the demo seed", () => {
      let container: MedusaContainer
      const seed = () => seedDemo({ container, args: [] } as never)

      beforeAll(async () => {
        container = getContainer()
        await seed()
      })

      afterAll(async () => {
        const { data } = await container
          .resolve(ContainerRegistrationKeys.QUERY)
          .graph({ entity: "product_image", fields: ["url"] })
        await Promise.all(
          data.map((image) =>
            rm(path.join(process.cwd(), "static", path.basename(new URL(image.url).pathname)), {
              force: true,
            })
          )
        )
      })

      it("shows every one of its 73 pieces, each passing the publish gate", async () => {
        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        const { data } = await query.graph({ entity: "product", fields: ["id"] })
        const pieces = await loadPieces(
          query,
          data.map((row) => row.id)
        )
        const held = pieces.flatMap((piece) =>
          piece.readiness.publishable
            ? []
            : [`${piece.row.handle}: ${piece.readiness.blockers.map((one) => one.code).join(", ")}`]
        )

        expect(data).toHaveLength(73)
        expect(held).toEqual([])
        expect(await loadShownPieces(query)).toHaveLength(73)
      })

      it("numbers each prefix's SKUs from 001, and writes each piece's facts from its record", async () => {
        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        const { data } = await query.graph({
          entity: "product",
          fields: ["handle", "hs_code", "variants.sku", "variants.weight", "product_details.*"],
          filters: { handle: ["bird-motif-lidded-basket", "yellow-floral-stripe-saree"] },
        })
        // Read loosely, so the lines type-check with and without Medusa's generated types.
        const rows = data as unknown as SeededRow[]
        const basket = rows.find((row) => row.handle === "bird-motif-lidded-basket")!
        const saree = rows.find((row) => row.handle === "yellow-floral-stripe-saree")!

        expect(basket.hs_code).toBe("4602")
        expect(basket.variants.map((variant) => variant.weight)).toEqual([600])
        expect(basket.variants[0]?.sku).toMatch(/^SABAI-BSK-\d{3}$/)
        expect(basket.product_details).toMatchObject({
          craft_key: "sabai",
          materials: ["plant_fibre"],
          whats_included: {
            items: [{ quantity: 1, item: "basket with lid" }],
            excludes: ["cloth"],
          },
        })
        // The saree with a blouse-piece option: a SKU for each of its two variants.
        const skus = saree.variants.map((variant) => variant.sku).sort()
        expect(skus).toHaveLength(2)
        for (const sku of skus) expect(sku).toMatch(/^KANTHA-SAR-\d{3}$/)
        const all = await query.graph({ entity: "product_variant", fields: ["sku"] })
        const numbers = all.data.flatMap(({ sku }) => (sku?.startsWith("SABAI-BSK-") ? [sku] : []))
        expect(numbers.sort()[0]).toBe("SABAI-BSK-001")
      })

      it("changes nothing on a second run", async () => {
        const before = await snapshot(container, CATALOGUE)
        await seed()
        expect(await snapshot(container, CATALOGUE)).toEqual(before)
      })
    })
  },
})
