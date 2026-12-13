import {
  // @ts-expect-error slice 58 brings the availability route, with the payment holds
  AvailabilityResponse,
  CatalogProductResponse,
  CatalogResult,
  type CatalogProductDTO,
  type CatalogResultDTO,
  type ProductDetailsInput,
} from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import {
  createProductCategoriesWorkflow,
  createProductTypesWorkflow,
} from "@medusajs/medusa/core-flows"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { forgetShownPieces } from "../../src/modules/catalog/load"
import { readProductDetails } from "../../src/modules/catalog/readiness"
import { runSetupStore } from "../../src/scripts/setup-store"
import { upsertProductDetailsWorkflow } from "../../src/workflows/catalog/upsert-product-details"
import {
  catalogFixture,
  completeDetails,
  createPiece,
  type CatalogFixture,
  type CreatedPiece,
} from "../helpers/catalog"

jest.setTimeout(180_000)

// The catalogue routes end to end (04 D.2, D.3, D.6; T2.1): the booted
// backend, the store setup-store creates, and pieces written through Medusa's
// own workflows and the catalog module's upsert. One complete piece and one
// Dokra piece are shown; four others are published or created in the ways
// the gate must refuse: a piece with no material, a product
// a script published with no details, a product outside the storefront sales
// channel, and a complete draft. No catalogue route serves any of the four,
// and the readiness read names each blocker.
//
// The old store's file. A saved fact is the owner's word (ADR 0112), so its piece whose material
// had only a photograph behind it is now a piece with no material, hidden by a value, and the case
// of that photograph and the lines of sources are gone. The backend keeps a copy of the shown
// pieces (ADR 0110), so each case forgets it first: the suite puts the database back between
// cases, which no subscriber hears of. A case that also reads the crafts' facet, a piece's place,
// the search, the arrival batches, the payment holds or a post's pieces waits for its slice. The
// store's own cases for the listing and a piece's page are in catalog-route.spec.ts.

medusaIntegrationTestRunner({
  moduleName: "catalog",
  testSuite: ({ api, getContainer }) => {
    describe("the catalogue routes", () => {
      let container: MedusaContainer
      let headers: { headers: Record<string, string> }
      let fixture: CatalogFixture
      let shown: CreatedPiece
      let dokra: CreatedPiece
      let noMaterial: CreatedPiece
      let scripted: CreatedPiece
      let offChannel: CreatedPiece
      let draft: CreatedPiece

      const get = (path: string) => api.get(path, { ...headers, validateStatus: () => true })
      // A refused read fails with its body, so a broken load names its cause.
      const ok = async (path: string): Promise<unknown> => {
        const { status, data } = await get(path)
        if (status !== 200) throw new Error(`${path} answered ${status}: ${JSON.stringify(data)}`)
        return data
      }
      const catalog = async (query = ""): Promise<CatalogResultDTO> =>
        CatalogResult.parse(await ok(`/store/catalog${query}`))
      const handlesOf = (result: CatalogResultDTO) => result.cards.map((card) => card.handle)
      const dokraDetails: Partial<ProductDetailsInput> = {
        craft_key: "dokra",
        // @ts-expect-error slice 41 brings a piece's place, and slice 35 its GST rate class
        district: "Bankura",
        whats_included: { items: [{ quantity: 1, item: "owl figurine" }], excludes: [] },
        materials: ["brass"],
        specs: [{ key: "height", value: "12", unit: "cm" }],
        gst_rate_class: "flat_18",
      }

      beforeAll(async () => {
        container = getContainer()
        const { publishableKey } = await runSetupStore(container, { appEnv: "test", check: false })
        headers = { headers: { "x-publishable-api-key": String(publishableKey) } }
        fixture = await catalogFixture(container)

        shown = await createPiece(container, fixture, {
          handle: "indigo-kantha-saree",
          title: "Indigo Kantha saree",
          sku: "KANTHA-SAR-001",
          price: 3200,
        })
        noMaterial = await createPiece(container, fixture, {
          handle: "no-material-saree",
          title: "Kantha saree with no material",
          sku: "KANTHA-SAR-002",
          price: 2800,
          details: { materials: [] },
        })
        scripted = await createPiece(container, fixture, {
          handle: "scripted-saree",
          title: "Saree a script published",
          sku: "KANTHA-SAR-003",
          price: 2600,
          details: null,
        })
        offChannel = await createPiece(container, fixture, {
          handle: "wholesale-saree",
          title: "Wholesale Kantha saree",
          sku: "KANTHA-SAR-004",
          price: 2400,
          channel_ids: [fixture.other_channel_id],
        })
        draft = await createPiece(container, fixture, {
          handle: "draft-saree",
          title: "Draft Kantha saree",
          sku: "KANTHA-SAR-005",
          price: 2200,
          status: "draft",
        })
        dokra = await createPiece(container, fixture, {
          handle: "dokra-owl",
          title: "Dokra owl",
          sku: "DOKRA-SAR-001",
          price: 1800,
          details: dokraDetails,
        })
      })

      beforeEach(() => forgetShownPieces(container))

      it.skip("slice 41: serves only the published pieces that pass the gate, newest first, with facets and batches", async () => {
        const result = await catalog()

        expect(handlesOf(result)).toEqual(["dokra-owl", "indigo-kantha-saree"])
        expect(result.total).toBe(2)
        expect(result.cards[1]).toMatchObject({
          title: "Indigo Kantha saree",
          image: {
            url: "https://media.example/indigo-kantha-saree-1.webp",
            alt: "The saree spread out in daylight",
          },
          craft: { handle: "kantha", name: "Kantha" },
          place: {
            district: "Birbhum",
            state_code: "in-wb",
            state_name: "West Bengal",
            origin_confidence: "craft_association",
          },
          price_paise: 320000,
          stock_nature: "small_batch",
          availability: "in_stock",
          available_quantity: 3,
          arrived_on: "2026-09-25",
        })
        // Each craft and item type carries the first photographs of its
        // newest listed pieces, newest first (issue #164, ADR-300), so the
        // home's tiles read no page of their own.
        // @ts-expect-error slice 41 brings the craft facet
        const photographed = (values: CatalogResultDTO["facets"]["craft"]) =>
          // @ts-expect-error slice 41 brings each value's photographs
          values.map(({ key, label, count, images }) => [
            key,
            label,
            count,
            // @ts-expect-error slice 41 brings each value's photographs
            images.map((image) => image.url),
          ])
        // @ts-expect-error slice 41 brings the craft facet
        expect(photographed(result.facets.craft)).toEqual([
          ["dokra", "Dokra", 1, ["https://media.example/dokra-owl-1.webp"]],
          ["kantha", "Kantha", 1, ["https://media.example/indigo-kantha-saree-1.webp"]],
        ])
        expect(photographed(result.facets.type)).toEqual([
          [
            "saree",
            "Saree",
            2,
            [
              "https://media.example/dokra-owl-1.webp",
              "https://media.example/indigo-kantha-saree-1.webp",
            ],
          ],
        ])
        expect(result.facets.price.map((band) => [band.key, band.count])).toEqual([
          ["under-1000", 0],
          ["1000-2999", 1],
          ["3000-9999", 1],
          ["10000-and-over", 0],
        ])
        // @ts-expect-error slice 34 brings the arrival batches
        expect(result.batches).toEqual([
          {
            handle: "september-2026",
            title: "September 2026",
            arrived_on: "2026-09-25",
            note: "From Nanoor and Bolpur.",
            count: 2,
          },
        ])
      })

      it.skip("slice 42: keeps a value its filters leave without a piece at zero, and names each item type's plural (ADR-150, ADR-164)", async () => {
        // The suite's database is restored before each case, so the diaries
        // exist for this case alone. The fixture's Saree type has no plural.
        const { result: types } = await createProductTypesWorkflow(container).run({
          input: {
            product_types: [
              { value: "Diary", metadata: { v: 1, sku_code: "DIA", plural: "diaries" } },
            ],
          },
        })
        await createPiece(container, fixture, {
          handle: "kantha-diary",
          title: "Kantha diary",
          sku: "KANTHA-DIA-001",
          price: 650,
          type_id: types[0]!.id,
          details: {
            whats_included: { items: [{ quantity: 1, item: "diary" }], excludes: [] },
            specs: [{ key: "length", value: "21", unit: "cm" }],
          },
        })

        const diaries = await catalog("?type=diary")
        expect(handlesOf(diaries)).toEqual(["kantha-diary"])
        // Search finds the type by the plural its record names (ADR-336).
        expect(handlesOf(await catalog("?q=diaries"))).toEqual(["kantha-diary"])
        // @ts-expect-error slice 41 brings the craft facet
        expect(diaries.facets.craft.map((value) => [value.key, value.count])).toEqual([
          ["kantha", 1],
          ["dokra", 0],
        ])
        // @ts-expect-error slice 42 brings the search
        expect(diaries.facets.type.map((value) => [value.key, value.count, value.plural])).toEqual([
          ["saree", 2, null],
          ["diary", 1, "diaries"],
        ])
        expect(diaries.facets.price.map((band) => [band.key, band.count])).toEqual([
          ["under-1000", 1],
          ["1000-2999", 0],
          ["3000-9999", 0],
          ["10000-and-over", 0],
        ])
        // A craft's page lists its own item types only: Dokra has no diary.
        const dokraPage = await catalog("?craft=dokra&sold=last")
        expect(dokraPage.facets.type.map((value) => [value.key, value.count])).toEqual([
          ["saree", 1],
        ])
      })

      it.skip("slice 42: filters, searches with alias expansion and offers a craft for a near miss", async () => {
        expect(handlesOf(await catalog("?craft=dokra"))).toEqual(["dokra-owl"])
        expect(handlesOf(await catalog("?craft[]=kantha&craft[]=dokra"))).toEqual([
          "dokra-owl",
          "indigo-kantha-saree",
        ])
        expect(handlesOf(await catalog("?q=Dhokra"))).toEqual(["dokra-owl"])
        // And a craft by its native name (ADR-336).
        expect(handlesOf(await catalog(`?q=${encodeURIComponent("কাঁথা")}`))).toEqual([
          "indigo-kantha-saree",
        ])
        expect(handlesOf(await catalog("?sort=price_asc"))).toEqual([
          "dokra-owl",
          "indigo-kantha-saree",
        ])
        const missed = await catalog("?q=kanta")
        expect(missed.total).toBe(0)
        // @ts-expect-error slice 42 brings the search
        expect(missed.did_you_mean).toBe("Kantha")
      })

      it.skip("slice 41: keeps a craft's sold pieces last and counted in its own scope only (ADR-146)", async () => {
        // Each sold piece sits where a sort would otherwise put it before the
        // owl: the elephant is the newest and the cheapest, the turtle the
        // dearest. A sold Kantha piece shows on no Dokra page.
        await createPiece(container, fixture, {
          handle: "dokra-turtle",
          title: "Dokra turtle",
          sku: "DOKRA-SAR-002",
          price: 2200,
          stocked: 0,
          details: dokraDetails,
        })
        await createPiece(container, fixture, {
          handle: "dokra-elephant",
          title: "Dokra elephant",
          sku: "DOKRA-SAR-003",
          price: 900,
          stocked: 0,
          details: dokraDetails,
        })
        await createPiece(container, fixture, {
          handle: "sold-kantha-saree",
          title: "Sold Kantha saree",
          sku: "KANTHA-SAR-007",
          price: 1500,
          stocked: 0,
        })

        const craftPage = async (sort: string) => {
          const result = await catalog(`?craft=dokra&sold=last&sort=${sort}`)
          expect(result.total).toBe(3)
          expect(result.cards.map((card) => card.availability)).toEqual([
            "in_stock",
            "sold_out",
            "sold_out",
          ])
          return handlesOf(result)
        }
        expect(await craftPage("newest")).toEqual(["dokra-owl", "dokra-elephant", "dokra-turtle"])
        expect(await craftPage("price_asc")).toEqual([
          "dokra-owl",
          "dokra-elephant",
          "dokra-turtle",
        ])
        expect(await craftPage("price_desc")).toEqual([
          "dokra-owl",
          "dokra-turtle",
          "dokra-elephant",
        ])
        const record = await catalog("?craft=dokra&sold=last")
        // @ts-expect-error slice 41 brings the craft facet
        expect(record.facets.craft.map((value) => [value.key, value.count])).toEqual([
          ["dokra", 3],
          ["kantha", 1],
        ])

        // A category, a search, a craft filter without the option and the
        // shop leave every sold piece out.
        expect(handlesOf(await catalog("?category=textiles"))).toEqual([
          "dokra-owl",
          "indigo-kantha-saree",
        ])
        expect(handlesOf(await catalog("?q=dokra"))).toEqual(["dokra-owl"])
        expect(handlesOf(await catalog("?craft=dokra"))).toEqual(["dokra-owl"])
        expect((await catalog()).total).toBe(2)
        // The option belongs to one craft's scope.
        expect((await get("/store/catalog?sold=last")).status).toBe(400)
        expect((await get("/store/catalog?category=textiles&craft=dokra&sold=last")).status).toBe(
          400
        )
      })

      it.skip("slice 72: answers the pieces named by id that can be bought, leaving out the sold and the unpublished (ADR-271)", async () => {
        // A post names its pieces by product id (#514): the catalogue answers
        // the shown pieces among them that can be bought, each card with its
        // id, so the storefront puts them in the post's order.
        const sold = await createPiece(container, fixture, {
          handle: "dokra-turtle",
          title: "Dokra turtle",
          sku: "DOKRA-SAR-002",
          price: 2200,
          stocked: 0,
          details: dokraDetails,
        })
        const named = [shown, sold, draft, scripted, offChannel, dokra].map(
          (piece) => piece.product_id
        )
        const result = await catalog(`?${named.map((id) => `id=${id}`).join("&")}`)
        expect(handlesOf(result)).toEqual(["dokra-owl", "indigo-kantha-saree"])
        expect(result.cards.map((card) => card.id)).toEqual([dokra.product_id, shown.product_id])
        expect(result.total).toBe(2)
        // @ts-expect-error slice 72 brings the pieces a post names
        expect(result.applied.id).toEqual(named)

        // One id alone, in the bracket form too, and none of a piece the store shows.
        expect(handlesOf(await catalog(`?id[]=${shown.product_id}`))).toEqual([
          "indigo-kantha-saree",
        ])
        expect((await catalog(`?id=${sold.product_id}&id=${draft.product_id}`)).cards).toEqual([])
        // Sold pieces come last in one craft's scope only, never among named pieces.
        expect(
          (await get(`/store/catalog?craft=dokra&sold=last&id=${dokra.product_id}`)).status
        ).toBe(400)
      })

      it.skip("slice 41: serves the product page DTO with public facts, similar pieces and no sources", async () => {
        const data = await ok("/store/catalog/products/indigo-kantha-saree")

        const dto: CatalogProductDTO = CatalogProductResponse.parse(data)
        expect(dto.product).toMatchObject({
          handle: "indigo-kantha-saree",
          type: { slug: "saree", value: "Saree" },
          category: { handle: "textiles", name: "Textiles" },
        })
        expect(dto.product.images).toEqual([
          {
            id: shown.image_id,
            url: "https://media.example/indigo-kantha-saree-1.webp",
            alt: "The saree spread out in daylight",
            shot_type: "hero",
            is_actual_piece: true,
            licence: "Owner's own photograph",
            credit: null,
            requires_attribution: false,
          },
        ])
        expect(dto.variants).toEqual([
          {
            id: shown.variant_id,
            title: "One size",
            sku: "KANTHA-SAR-001",
            price_paise: 320000,
            options: [{ title: "Size", value: "One size" }],
            availability: "in_stock",
            available_quantity: 3,
          },
        ])
        expect(dto.facts).toMatchObject({
          craft_key: "kantha",
          state_name: "West Bengal",
          district: "Birbhum",
          materials: ["cotton"],
          specs: [{ key: "saree_length", value: "5.5", unit: "m" }],
          care_text: null,
          gst_rate_class: "apparel_threshold",
        })
        expect(dto.craft.handle).toBe("kantha")
        // @ts-expect-error slice 34 brings the arrival batches
        expect(dto.batch).toEqual({
          handle: "september-2026",
          title: "September 2026",
          arrived_on: "2026-09-25",
          note: "From Nanoor and Bolpur.",
        })
        expect(dto.similar.map((card) => card.handle)).toEqual(["dokra-owl"])
        expect(JSON.stringify(data)).not.toContain("sources")
      })

      it("ranks the saree's similar pieces by category, then craft: its category's pieces before any other Kantha piece", async () => {
        // The suite's database is restored before each case, so the category,
        // the item type and the two pieces exist for this case alone.
        const { result: categories } = await createProductCategoriesWorkflow(container).run({
          input: {
            product_categories: [
              { name: "Home and living", handle: "home-and-living", is_active: true },
            ],
          },
        })
        const { result: types } = await createProductTypesWorkflow(container).run({
          input: { product_types: [{ value: "Diary", metadata: { v: 1, sku_code: "DIA" } }] },
        })
        await createPiece(container, fixture, {
          handle: "ivory-kantha-saree",
          title: "Ivory Kantha saree",
          sku: "KANTHA-SAR-006",
          price: 3400,
        })
        // The newest shown piece, of the saree's craft but not its category:
        // the craft first would have led the row with it.
        await createPiece(container, fixture, {
          handle: "kantha-diary",
          title: "Kantha diary",
          sku: "KANTHA-DIA-001",
          price: 650,
          type_id: types[0]!.id,
          category_id: categories[0]!.id,
          details: {
            whats_included: { items: [{ quantity: 1, item: "diary" }], excludes: [] },
            specs: [{ key: "length", value: "21", unit: "cm" }],
          },
        })

        const dto = CatalogProductResponse.parse(
          await ok("/store/catalog/products/indigo-kantha-saree")
        )
        // Textiles newest first (the fixture's Dokra piece is a Textiles
        // saree too), then the Kantha diary.
        expect(dto.similar.map((card) => card.handle)).toEqual([
          "ivory-kantha-saree",
          "dokra-owl",
          "kantha-diary",
        ])
      })

      it.skip("slice 58: answers availability for the shown variants only", async () => {
        const ids = [shown, dokra, noMaterial, scripted, offChannel, draft].map(
          (piece) => piece.variant_id
        )
        const data = await ok(
          `/store/availability?${ids.map((id) => `variant_id[]=${id}`).join("&")}`
        )

        expect(AvailabilityResponse.parse(data)).toEqual({
          variants: [
            { variant_id: shown.variant_id, state: "in_stock", available_quantity: 3 },
            { variant_id: dokra.variant_id, state: "in_stock", available_quantity: 3 },
          ],
        })
      })

      it("never serves a product a script published without details, nor one outside the storefront channel", async () => {
        const handles = handlesOf(await catalog())
        expect(handles).not.toContain("scripted-saree")
        expect(handles).not.toContain("wholesale-saree")
        expect(handles).not.toContain("draft-saree")
        for (const handle of ["scripted-saree", "wholesale-saree", "draft-saree"]) {
          expect((await get(`/store/catalog/products/${handle}`)).status).toBe(404)
        }

        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        expect((await readProductDetails(query, scripted.product_id))?.readiness).toMatchObject({
          verdict: "published_but_hidden",
          blockers: [{ code: "details_missing" }],
        })
        expect((await readProductDetails(query, offChannel.product_id))?.readiness).toMatchObject({
          verdict: "published_but_hidden",
          blockers: [{ code: "not_in_storefront_channel" }],
        })
        expect((await readProductDetails(query, draft.product_id))?.readiness).toMatchObject({
          verdict: "ready_to_publish",
          heading: "Ready to publish",
          blockers: [],
        })
      })

      it.skip("slice 41: keeps one details row per product across saves, and the next read shows the change", async () => {
        await upsertProductDetailsWorkflow(container).run({
          input: {
            product_id: shown.product_id,
            // @ts-expect-error slice 41 brings a piece's place
            details: { ...completeDetails(shown.image_id), district: "Bolpur, Birbhum" },
          },
        })

        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        const { data: rows } = await query.graph({
          entity: "product_details",
          fields: ["id", "district", "updated_at"],
          filters: { product_id: shown.product_id },
        })
        expect(rows).toHaveLength(1)
        // The district's column comes with a later slice, so Medusa's generated types don't have
        // it yet: read loosely, the line type-checks with and without those types.
        expect((rows[0] as { district?: unknown } | undefined)?.district).toBe("Bolpur, Birbhum")
        const { data } = await get("/store/catalog/products/indigo-kantha-saree")
        // @ts-expect-error slice 41 brings a piece's place
        expect(CatalogProductResponse.parse(data).facts.district).toBe("Bolpur, Birbhum")

        // The save is the piece's latest change, so its card carries the
        // save's time: the sitemap's lastModified (04 E.9).
        const card = (await catalog()).cards.find((one) => one.handle === "indigo-kantha-saree")
        expect(card?.updated_at).toBe(new Date(rows[0]!.updated_at).toISOString())
      })

      it("refuses details outside the shared schema before writing anything", async () => {
        // The workflow engine hands the step's error back as a plain object,
        // so the assertion reads its message rather than its class.
        const run = upsertProductDetailsWorkflow(container).run({
          input: {
            product_id: shown.product_id,
            details: { ...completeDetails(shown.image_id), craft_key: "ajrakh" as "kantha" },
          },
        })
        await expect(run).rejects.toMatchObject({
          message: expect.stringMatching(/^craft_key: /),
        })

        const { data } = await get("/store/catalog/products/indigo-kantha-saree")
        expect(CatalogProductResponse.parse(data).facts.craft_key).toBe("kantha")
      })

      it.skip("slice 58: refuses a malformed query with 400", async () => {
        expect((await get("/store/catalog?sort=popular")).status).toBe(400)
        expect((await get("/store/catalog?page=0")).status).toBe(400)
        expect((await get("/store/availability")).status).toBe(400)
      })
    })
  },
})
