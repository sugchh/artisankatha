import { CatalogProductResponse, CatalogResult, type CatalogResultDTO } from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, ProductStatus } from "@medusajs/framework/utils"
import {
  createProductCategoriesWorkflow,
  createProductTypesWorkflow,
  updateProductsWorkflow,
} from "@medusajs/medusa/core-flows"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { forgetShownPieces } from "../../src/modules/catalog/load"
import { setupStore } from "../../src/scripts/setup-store"
import storefrontRevalidate from "../../src/subscribers/storefront-revalidate"
import { catalogFixture, createPiece, type CreatedPiece } from "../helpers/catalog"
import { eventsHaveRun } from "../helpers/events"

jest.setTimeout(180_000)

// The store's own cases for the catalogue's routes: the listing as lessons 103 and 108 bring it
// (ADR 0110, ADR 0116), with the crafts of lesson 112, and a piece's own page as lesson 106 brings
// it (ADR 0114). Each case starts from setup-store's store and pieces made through Medusa's own
// workflows, the paths Admin takes, so this file keeps them apart from the old file, whose pieces
// the suite keeps for every case.

medusaIntegrationTestRunner({
  moduleName: "catalog-route",
  testSuite: ({ api, getContainer }) => {
    let container: MedusaContainer
    let key: { headers: Record<string, string> }

    const get = (path: string) => api.get(path, { ...key, validateStatus: () => true })
    const update = (id: string, change: Record<string, unknown>) =>
      updateProductsWorkflow(container).run({ input: { selector: { id }, update: change } })

    describe("GET /store/catalog", () => {
      let saree: CreatedPiece
      let owl: CreatedPiece

      // A refused read fails with its body, so a broken load names its cause.
      const read = async (query = ""): Promise<CatalogResultDTO> => {
        const { status, data } = await get(`/store/catalog${query}`)
        if (status !== 200) throw new Error(`${query} answered ${status}: ${JSON.stringify(data)}`)
        return CatalogResult.parse(data)
      }
      const handlesOf = (result: CatalogResultDTO) => result.cards.map((card) => card.handle)

      beforeEach(async () => {
        container = getContainer()
        // The suite puts the database back between cases, which no subscriber hears of.
        await forgetShownPieces(container)
        const { publishableKey } = await setupStore(container)
        key = { headers: { "x-publishable-api-key": publishableKey } }
        const fixture = await catalogFixture(container)
        const { result: types } = await createProductTypesWorkflow(container).run({
          input: { product_types: [{ value: "Figurine", metadata: { v: 1, sku_code: "FIG" } }] },
        })
        const { result: categories } = await createProductCategoriesWorkflow(container).run({
          input: { product_categories: [{ name: "Art", handle: "art", is_active: true }] },
        })
        const owlFacts = {
          craft_key: "dokra" as const,
          whats_included: { items: [{ quantity: 1, item: "owl figurine" }], excludes: [] },
          materials: ["brass" as const],
          specs: [{ key: "height" as const, value: "12", unit: "cm" }],
        }

        saree = await createPiece(container, fixture, {
          handle: "kantha-saree",
          title: "Kantha saree",
          sku: "KANTHA-SAR-001",
          price: 3200,
          stocked: 3,
        })
        owl = await createPiece(container, fixture, {
          handle: "dokra-owl",
          title: "Dokra owl",
          sku: "DOKRA-FIG-001",
          price: 1800,
          stocked: 2,
          type_id: types[0]!.id,
          category_id: categories[0]!.id,
          details: owlFacts,
        })
        await createPiece(container, fixture, {
          handle: "dokra-horse",
          title: "Dokra horse",
          sku: "DOKRA-FIG-002",
          price: 2200,
          stocked: 0,
          type_id: types[0]!.id,
          details: owlFacts,
        })
        const draft = await createPiece(container, fixture, {
          handle: "draft-stole",
          title: "Draft stole",
          sku: "KANTHA-SAR-002",
          price: 2600,
          stocked: 1,
        })
        const wholesale = await createPiece(container, fixture, {
          handle: "wholesale-stole",
          title: "Wholesale stole",
          sku: "KANTHA-SAR-003",
          price: 2400,
          stocked: 1,
        })
        await update(draft.product_id, { status: ProductStatus.DRAFT })
        await update(wholesale.product_id, { sales_channels: [] })
      })

      it("answers the published pieces of the storefront's channel, newest first, with their cards and facets", async () => {
        const result = await read()

        // The sold horse, the draft and the stole outside the storefront's channel are left out.
        expect(handlesOf(result)).toEqual(["dokra-owl", "kantha-saree"])
        expect(result).toMatchObject({ total: 2, page: 1, page_size: 24, page_count: 1 })
        expect(result.cards[1]).toEqual({
          id: saree.product_id,
          handle: "kantha-saree",
          title: "Kantha saree",
          craft: { handle: "kantha", name: "Kantha" },
          district: "Birbhum",
          // The photograph's own words from its note (ADR 0114).
          image: {
            url: "https://media.example/kantha-saree-1.webp",
            alt: "The saree spread out in daylight",
          },
          price_paise: 320000,
          stock_nature: "small_batch",
          is_assorted: false,
          availability: "in_stock",
          available_quantity: 3,
          // The day of the fixture's batch, which every piece of it carries.
          arrived_on: "2026-09-25",
          updated_at: expect.stringMatching(/^\d{4}-\d\d-\d\dT/),
        })
        const photo = (handle: string) => ({
          url: `https://media.example/${handle}-1.webp`,
          alt: "The saree spread out in daylight",
        })
        // The sold horse gives the Dokra and figurine values no count and no photograph.
        expect(result.facets.craft).toEqual([
          { key: "dokra", label: "Dokra", count: 1, images: [photo("dokra-owl")] },
          { key: "kantha", label: "Kantha", count: 1, images: [photo("kantha-saree")] },
        ])
        expect(result.facets.type).toEqual([
          {
            key: "figurine",
            label: "Figurine",
            count: 1,
            images: [photo("dokra-owl")],
            plural: null,
          },
          {
            key: "saree",
            label: "Saree",
            count: 1,
            images: [photo("kantha-saree")],
            plural: null,
          },
        ])
        expect(result.facets.price.map(({ key, count }) => [key, count])).toEqual([
          ["under-1000", 0],
          ["1000-2999", 1],
          ["3000-9999", 1],
          ["10000-and-over", 0],
        ])
        expect(result.applied).toEqual({
          q: null,
          category: null,
          batch: null,
          in_craft: null,
          craft: [],
          type: [],
          price: [],
          sort: "newest",
        })
        // A batch counts the sold horse: it is still a piece of its batch.
        expect(result.batches).toEqual([
          {
            handle: "september-2026",
            title: "September 2026",
            arrived_on: "2026-09-25",
            note: "From Nanoor and Bolpur.",
            count: 3,
          },
        ])
      })

      it("lists one arrival batch's pieces, and none of a batch it doesn't have", async () => {
        const batch = await read("?batch=september-2026")
        expect(handlesOf(batch)).toEqual(["dokra-owl", "kantha-saree"])
        expect(batch.applied.batch).toBe("september-2026")
        const unknown = await read("?batch=october-2026")
        expect(unknown).toMatchObject({ cards: [], total: 0 })
        // The batches are the stall's, whatever the listing's scope.
        expect(unknown.batches.map((each) => each.handle)).toEqual(["september-2026"])
      })

      it("applies a category, item types, price bands, a sort and a page", async () => {
        expect(handlesOf(await read("?category=art"))).toEqual(["dokra-owl"])
        expect(handlesOf(await read("?category=textiles"))).toEqual(["kantha-saree"])
        expect(handlesOf(await read("?type=saree"))).toEqual(["kantha-saree"])
        expect(handlesOf(await read("?type=saree&type=figurine"))).toEqual([
          "dokra-owl",
          "kantha-saree",
        ])
        expect(handlesOf(await read("?type[]=figurine"))).toEqual(["dokra-owl"])
        expect(handlesOf(await read("?price=1000-2999"))).toEqual(["dokra-owl"])
        expect(handlesOf(await read("?sort=price_desc"))).toEqual(["kantha-saree", "dokra-owl"])
        expect(await read("?page=2")).toMatchObject({ cards: [], total: 2, page: 2 })
        expect((await read("?category=art&type=figurine&sort=price_asc")).applied).toEqual({
          q: null,
          category: "art",
          batch: null,
          in_craft: null,
          craft: [],
          type: ["figurine"],
          price: [],
          sort: "price_asc",
        })
        expect(await read("?category=jewellery")).toMatchObject({ cards: [], total: 0 })
      })

      it("lists a craft's pieces that can be bought, as the page's scope or as a filter", async () => {
        // The horse is Dokra's too, and sold, so neither answer lists it.
        const page = await read("?in_craft=dokra")
        expect(handlesOf(page)).toEqual(["dokra-owl"])
        expect(page.applied).toMatchObject({ in_craft: "dokra", craft: [] })
        expect(page.facets.craft.map(({ key, count }) => [key, count])).toEqual([["dokra", 1]])
        expect(page.facets.type.map(({ key, count }) => [key, count])).toEqual([["figurine", 1]])

        const filtered = await read("?craft=dokra")
        expect(handlesOf(filtered)).toEqual(["dokra-owl"])
        expect(filtered.facets.craft.map(({ key, count }) => [key, count])).toEqual([
          ["dokra", 1],
          ["kantha", 1],
        ])
        expect(filtered.facets.type.map(({ key, count }) => [key, count])).toEqual([
          ["figurine", 1],
          ["saree", 0],
        ])
      })

      // The store's own (ADR 0123): the old search read none of the three.
      it("searches a piece's kind, its materials and its state too, and finds nothing for a word no piece holds", async () => {
        expect(handlesOf(await read("?q=textiles"))).toEqual(["kantha-saree"])
        expect(handlesOf(await read("?q=brass"))).toEqual(["dokra-owl"])
        expect(handlesOf(await read("?q=west%20bengal"))).toEqual(["dokra-owl", "kantha-saree"])
        expect(await read("?q=ajrak")).toMatchObject({
          total: 0,
          did_you_mean: null,
          applied: { q: "ajrak" },
        })
      })

      it("refuses a malformed query with 400", async () => {
        for (const query of [
          "q=",
          `q=${"a".repeat(121)}`,
          "sort=popular",
          "page=0",
          "page=x",
          "type=",
          "category=",
          "batch=",
          "craft=",
          "in_craft=",
          "in_craft=dokra&in_craft=kantha",
        ]) {
          const { status } = await get(`/store/catalog?${query}`)
          expect([query, status]).toEqual([query, 400])
        }
      })

      it("answers from its copy of the pieces until a change, and shows the change on the next read", async () => {
        // The pieces' own events reach the subscriber after they were made: the copy is read once
        // those have made it forget.
        await eventsHaveRun()
        expect((await read()).cards[1]?.title).toBe("Kantha saree")

        // A change Medusa never hears of, straight into Postgres: the copy still answers.
        await container
          .resolve(ContainerRegistrationKeys.PG_CONNECTION)
          .raw("update product set title = 'Indigo Kantha saree' where id = ?", [saree.product_id])
        expect((await read()).cards[1]?.title).toBe("Kantha saree")

        // Admin's save emits product.updated, and the subscriber forgets the copy before it tells
        // the storefront.
        await storefrontRevalidate({
          event: { name: "product.updated", data: { id: saree.product_id } },
          container,
        } as never)
        expect((await read()).cards[1]?.title).toBe("Indigo Kantha saree")
      })

      it("leaves out a piece the publish gate holds back, and shows it once the fact is filled in", async () => {
        await update(owl.product_id, { hs_code: null })
        await forgetShownPieces(container)
        expect(handlesOf(await read())).toEqual(["kantha-saree"])

        await update(owl.product_id, { hs_code: "8306" })
        await forgetShownPieces(container)
        expect(handlesOf(await read())).toEqual(["dokra-owl", "kantha-saree"])
      })
    })

    describe("GET /store/catalog/products/:handle", () => {
      let saree: CreatedPiece

      beforeEach(async () => {
        container = getContainer()
        await forgetShownPieces(container)
        const { publishableKey } = await setupStore(container)
        key = { headers: { "x-publishable-api-key": publishableKey } }
        const fixture = await catalogFixture(container)
        saree = await createPiece(container, fixture, {
          handle: "kantha-saree",
          title: "Kantha saree",
          price: 3200,
          option: {
            title: "Blouse piece",
            variants: [
              { value: "Not included", sku: "KANTHA-SAR-001" },
              { value: "Included", sku: "KANTHA-SAR-002" },
            ],
          },
          details: { care_text: "Dry clean only." },
        })
        await createPiece(container, fixture, {
          handle: "green-kantha-saree",
          title: "Green Kantha saree",
          sku: "KANTHA-SAR-003",
          price: 2800,
        })
        await createPiece(container, fixture, {
          handle: "unsized-saree",
          title: "Saree with no size",
          sku: "KANTHA-SAR-004",
          price: 2600,
          details: { specs: [] },
        })
        await createPiece(container, fixture, {
          handle: "draft-saree",
          title: "Draft saree",
          sku: "KANTHA-SAR-005",
          price: 2400,
          status: "draft",
        })
      })

      it("answers a shown piece's page: its photographs, its variants in Admin's order, its facts, its craft and its similar pieces", async () => {
        const { status, data } = await get("/store/catalog/products/kantha-saree")

        expect(status).toBe(200)
        const dto = CatalogProductResponse.parse(data)
        expect(dto.product).toEqual({
          handle: "kantha-saree",
          title: "Kantha saree",
          subtitle: null,
          description: null,
          type: { slug: "saree", value: "Saree" },
          category: { handle: "textiles", name: "Textiles" },
          images: [
            {
              id: saree.image_id,
              url: "https://media.example/kantha-saree-1.webp",
              alt: "The saree spread out in daylight",
              shot_type: "hero",
              is_actual_piece: true,
              licence: "Owner's own photograph",
              credit: null,
              requires_attribution: false,
            },
          ],
        })
        expect(dto.variants).toEqual([
          {
            id: saree.variant_ids[0],
            title: "Not included",
            sku: "KANTHA-SAR-001",
            price_paise: 320000,
            options: [{ title: "Blouse piece", value: "Not included" }],
            availability: "in_stock",
            available_quantity: 3,
          },
          {
            id: saree.variant_ids[1],
            title: "Included",
            sku: "KANTHA-SAR-002",
            price_paise: 320000,
            options: [{ title: "Blouse piece", value: "Included" }],
            availability: "in_stock",
            available_quantity: 3,
          },
        ])
        expect(dto.facts).toEqual({
          craft_key: "kantha",
          state_code: "in-wb",
          state_name: "West Bengal",
          district: "Birbhum",
          cluster: null,
          whats_included: { items: [{ quantity: 1, item: "saree" }], excludes: ["blouse piece"] },
          is_assorted: false,
          assorted_note: null,
          stock_nature: "small_batch",
          stock_nature_words: null,
          dispatch_days_min: 1,
          dispatch_days_max: 2,
          cod_eligible: true,
          returnable: true,
          making_method: null,
          loom_type: null,
          materials: ["cotton"],
          specs: [{ term: "Saree length", value: "5.5", unit: "m" }],
          care_text: "Dry clean only.",
          gst_rate_class: "apparel_threshold",
        })
        expect(dto.craft).toEqual({ handle: "kantha", name: "Kantha" })
        expect(dto.batch).toEqual({
          handle: "september-2026",
          title: "September 2026",
          arrived_on: "2026-09-25",
          note: "From Nanoor and Bolpur.",
        })
        // The piece itself, the hidden piece and the draft are never similar.
        expect(dto.similar.map((card) => card.handle)).toEqual(["green-kantha-saree"])
      })

      it("answers 404 alike for a draft, a piece the gate holds back, an unknown handle and one the store's addresses refuse", async () => {
        for (const handle of [
          "draft-saree",
          "unsized-saree",
          "no-such-saree",
          "Kantha-Saree",
          "a".repeat(101),
        ]) {
          const { status } = await get(`/store/catalog/products/${handle}`)
          expect([handle, status]).toEqual([handle, 404])
        }
      })
    })
  },
})
