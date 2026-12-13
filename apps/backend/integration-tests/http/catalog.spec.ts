import {
  // @ts-expect-error slice 32 brings the product page's stock route
  AvailabilityResponse,
  // @ts-expect-error slice 32 brings the product page's route
  CatalogProductResponse,
  CatalogResult,
  // @ts-expect-error slice 32 brings the product page's route
  type CatalogProductDTO,
  type CatalogResultDTO,
  type ProductDetailsInput,
} from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, ProductStatus } from "@medusajs/framework/utils"
import {
  createProductCategoriesWorkflow,
  createProductTypesWorkflow,
  updateProductsWorkflow,
} from "@medusajs/medusa/core-flows"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { forgetShownPieces } from "../../src/modules/catalog/load"
import { runSetupStore, setupStore } from "../../src/scripts/setup-store"
import storefrontRevalidate from "../../src/subscribers/storefront-revalidate"
// The publish gate's readiness (slice 32) and the facts' save (slice 30) are modules this file
// can't import yet: an import of a missing file stops the whole file. Their cases below wait.
import {
  // @ts-expect-error slice 32 brings the facts the publish gate reads
  OWNER_SOURCE,
  // @ts-expect-error slice 32 brings the facts the publish gate reads
  PHOTO_SOURCE,
  catalogFixture,
  // @ts-expect-error slice 30 brings a piece's facts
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
// the gate must refuse: a material supported only by a photograph, a product
// a script published with no details, a product outside the storefront sales
// channel, and a complete draft. No catalogue route serves any of the four,
// and the readiness read names each blocker.

medusaIntegrationTestRunner({
  moduleName: "catalog",
  testSuite: ({ api, getContainer }) => {
    describe("the catalogue routes", () => {
      let container: MedusaContainer
      let headers: { headers: Record<string, string> }
      let fixture: CatalogFixture
      let shown: CreatedPiece
      let dokra: CreatedPiece
      let photoSourced: CreatedPiece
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
        // @ts-expect-error slice 41 brings a piece's craft and place
        craft_key: "dokra",
        district: "Bankura",
        whats_included: { items: [{ quantity: 1, item: "owl figurine" }], excludes: [] },
        materials: ["brass"],
        specs: [{ key: "height", value: "12", unit: "cm" }],
        gst_rate_class: "flat_18",
        sources: {
          state_code: OWNER_SOURCE,
          district: OWNER_SOURCE,
          origin_confidence: OWNER_SOURCE,
          "materials.brass": OWNER_SOURCE,
          "specs.height": OWNER_SOURCE,
        },
      }

      beforeAll(async () => {
        container = getContainer()
        const { publishableKey } = await runSetupStore(container, { appEnv: "test", check: false })
        headers = { headers: { "x-publishable-api-key": String(publishableKey) } }
        fixture = await catalogFixture(container)

        // @ts-expect-error slice 32 brings the old helper's facts and options
        shown = await createPiece(container, fixture, {
          handle: "indigo-kantha-saree",
          title: "Indigo Kantha saree",
          sku: "KANTHA-SAR-001",
          price: 3200,
        })
        photoSourced = await createPiece(container, fixture, {
          handle: "photo-sourced-saree",
          title: "Photo-sourced Kantha saree",
          sku: "KANTHA-SAR-002",
          price: 2800,
          // @ts-expect-error slice 32 brings the old helper's facts and options
          details: {
            sources: { ...completeDetails("unused").sources, "materials.cotton": PHOTO_SOURCE },
          },
        })
        scripted = await createPiece(container, fixture, {
          handle: "scripted-saree",
          title: "Saree a script published",
          sku: "KANTHA-SAR-003",
          price: 2600,
          // @ts-expect-error slice 32 brings the old helper's facts and options
          details: null,
        })
        offChannel = await createPiece(container, fixture, {
          handle: "wholesale-saree",
          title: "Wholesale Kantha saree",
          sku: "KANTHA-SAR-004",
          price: 2400,
          // @ts-expect-error slice 32 brings the old helper's facts and options
          channel_ids: [fixture.other_channel_id],
        })
        draft = await createPiece(container, fixture, {
          handle: "draft-saree",
          title: "Draft Kantha saree",
          sku: "KANTHA-SAR-005",
          price: 2200,
          // @ts-expect-error slice 32 brings the old helper's facts and options
          status: "draft",
        })
        dokra = await createPiece(container, fixture, {
          handle: "dokra-owl",
          title: "Dokra owl",
          sku: "DOKRA-SAR-001",
          price: 1800,
          // @ts-expect-error slice 32 brings the old helper's facts and options
          details: dokraDetails,
        })
      })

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
          // @ts-expect-error slice 32 brings the old helper's facts and options
          type_id: types[0]!.id,
          details: {
            whats_included: { items: [{ quantity: 1, item: "diary" }], excludes: [] },
            specs: [{ key: "length", value: "21", unit: "cm" }],
            sources: {
              state_code: OWNER_SOURCE,
              district: OWNER_SOURCE,
              origin_confidence: OWNER_SOURCE,
              "materials.cotton": OWNER_SOURCE,
              "specs.length": OWNER_SOURCE,
            },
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
          // @ts-expect-error slice 32 brings the old helper's facts and options
          details: dokraDetails,
        })
        await createPiece(container, fixture, {
          handle: "dokra-elephant",
          title: "Dokra elephant",
          sku: "DOKRA-SAR-003",
          price: 900,
          stocked: 0,
          // @ts-expect-error slice 32 brings the old helper's facts and options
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
          // @ts-expect-error slice 32 brings the old helper's facts and options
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
        expect(dto.batch).toEqual({
          handle: "september-2026",
          title: "September 2026",
          arrived_on: "2026-09-25",
          note: "From Nanoor and Bolpur.",
        })
        // @ts-expect-error slice 41 brings the product page's similar pieces
        expect(dto.similar.map((card) => card.handle)).toEqual(["dokra-owl"])
        expect(JSON.stringify(data)).not.toContain("sources")
      })

      it.skip("slice 41: ranks the saree's similar pieces by category, then craft: its category's pieces before any other Kantha piece", async () => {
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
        // @ts-expect-error slice 32 brings the old helper's facts and options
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
          // @ts-expect-error slice 32 brings the old helper's facts and options
          type_id: types[0]!.id,
          category_id: categories[0]!.id,
          details: {
            whats_included: { items: [{ quantity: 1, item: "diary" }], excludes: [] },
            specs: [{ key: "length", value: "21", unit: "cm" }],
            sources: {
              state_code: OWNER_SOURCE,
              district: OWNER_SOURCE,
              origin_confidence: OWNER_SOURCE,
              "materials.cotton": OWNER_SOURCE,
              "specs.length": OWNER_SOURCE,
            },
          },
        })

        const dto = CatalogProductResponse.parse(
          await ok("/store/catalog/products/indigo-kantha-saree")
        )
        // Textiles newest first (the fixture's Dokra piece is a Textiles
        // saree too), then the Kantha diary.
        // @ts-expect-error slice 41 brings the product page's similar pieces
        expect(dto.similar.map((card) => card.handle)).toEqual([
          "ivory-kantha-saree",
          "dokra-owl",
          "kantha-diary",
        ])
      })

      it.skip("slice 32: answers availability for the shown variants only", async () => {
        const ids = [shown, dokra, photoSourced, scripted, offChannel, draft].map(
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

      it.skip("slice 32: serves a published piece with a photo-sourced material on no catalogue route, and its readiness says why", async () => {
        expect(handlesOf(await catalog())).not.toContain("photo-sourced-saree")
        expect((await get("/store/catalog/products/photo-sourced-saree")).status).toBe(404)
        expect(handlesOf(await catalog("?handle=photo-sourced-saree"))).toEqual([])

        // prettier-ignore
        const readiness = (
          // @ts-expect-error slice 32 brings the publish gate's readiness
          await readProductDetails(
            container.resolve(ContainerRegistrationKeys.QUERY),
            photoSourced.product_id
          )
        )?.readiness
        expect(readiness).toMatchObject({
          verdict: "published_but_hidden",
          heading: "Published but hidden from the store",
          publishable: false,
        })
        expect(readiness?.blockers).toEqual([
          {
            code: "source_photo_only",
            message: "The material cotton is supported only by a photograph",
            subject: "materials.cotton",
          },
        ])
      })

      it.skip("slice 32: never serves a product a script published without details, nor one outside the storefront channel", async () => {
        const handles = handlesOf(await catalog())
        expect(handles).not.toContain("scripted-saree")
        expect(handles).not.toContain("wholesale-saree")
        expect(handles).not.toContain("draft-saree")
        for (const handle of ["scripted-saree", "wholesale-saree", "draft-saree"]) {
          expect((await get(`/store/catalog/products/${handle}`)).status).toBe(404)
        }

        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        // @ts-expect-error slice 32 brings the publish gate's readiness
        expect((await readProductDetails(query, scripted.product_id))?.readiness).toMatchObject({
          verdict: "published_but_hidden",
          blockers: [{ code: "details_missing" }],
        })
        // @ts-expect-error slice 32 brings the publish gate's readiness
        expect((await readProductDetails(query, offChannel.product_id))?.readiness).toMatchObject({
          verdict: "published_but_hidden",
          blockers: [{ code: "not_in_storefront_channel" }],
        })
        // @ts-expect-error slice 32 brings the publish gate's readiness
        expect((await readProductDetails(query, draft.product_id))?.readiness).toMatchObject({
          verdict: "ready_to_publish",
          heading: "Ready to publish",
          blockers: [],
        })
      })

      it.skip("slice 30: keeps one details row per product across saves, and the next read shows the change", async () => {
        // @ts-expect-error slice 30 brings the facts' save
        await upsertProductDetailsWorkflow(container).run({
          input: {
            product_id: shown.product_id,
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
        expect(CatalogProductResponse.parse(data).facts.district).toBe("Bolpur, Birbhum")

        // The save is the piece's latest change, so its card carries the
        // save's time: the sitemap's lastModified (04 E.9).
        const card = (await catalog()).cards.find((one) => one.handle === "indigo-kantha-saree")
        expect(card?.updated_at).toBe(new Date(rows[0]!.updated_at).toISOString())
      })

      it.skip("slice 30: refuses details outside the shared schema before writing anything", async () => {
        // The workflow engine hands the step's error back as a plain object,
        // so the assertion reads its message rather than its class.
        // @ts-expect-error slice 30 brings the facts' save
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

      it.skip("slice 32: refuses a malformed query with 400", async () => {
        expect((await get("/store/catalog?sort=popular")).status).toBe(400)
        expect((await get("/store/catalog?page=0")).status).toBe(400)
        expect((await get("/store/availability")).status).toBe(400)
      })
    })

    // The store's own cases, for the route as lesson 103 brings it (ADR 0110): the old cases above
    // run once the crafts, the search, the arrival batches, the publish gate and the facts' save
    // come. Each case starts from setup-store's store and pieces made through Medusa's own
    // workflows, the paths Admin takes.
    describe("GET /store/catalog before the crafts", () => {
      let container: MedusaContainer
      let key: { headers: Record<string, string> }
      let saree: CreatedPiece
      let owl: CreatedPiece

      const get = (path: string) => api.get(path, { ...key, validateStatus: () => true })
      // A refused read fails with its body, so a broken load names its cause.
      const read = async (query = ""): Promise<CatalogResultDTO> => {
        const { status, data } = await get(`/store/catalog${query}`)
        if (status !== 200) throw new Error(`${query} answered ${status}: ${JSON.stringify(data)}`)
        return CatalogResult.parse(data)
      }
      const handlesOf = (result: CatalogResultDTO) => result.cards.map((card) => card.handle)
      const update = (id: string, change: Record<string, unknown>) =>
        updateProductsWorkflow(container).run({ input: { selector: { id }, update: change } })
      // Medusa hands each change's event to the subscriber after the workflow answers. A case that
      // counts on the copy waits for those to finish, as the revalidate spec does.
      const settled = () => new Promise((resolve) => setTimeout(resolve, 1_500))

      beforeEach(async () => {
        container = getContainer()
        // The suite puts the database back between cases, which no subscriber hears of.
        await forgetShownPieces(container)
        const { publishableKey } = await setupStore(container)
        key = { headers: { "x-publishable-api-key": publishableKey } }
        const fixture = await catalogFixture(container)
        const piece = (handle: string, title: string, price: number, stocked: number) =>
          createPiece(container, fixture, { handle, title, sku: handle, price, stocked })

        saree = await piece("kantha-saree", "Kantha saree", 3200, 3)
        owl = await piece("dokra-owl", "Dokra owl", 1800, 2)
        await piece("dokra-horse", "Dokra horse", 2200, 0)
        const draft = await piece("draft-stole", "Draft stole", 2600, 1)
        const wholesale = await piece("wholesale-stole", "Wholesale stole", 2400, 1)

        const { result: types } = await createProductTypesWorkflow(container).run({
          input: { product_types: [{ value: "Saree" }, { value: "Figurine" }] },
        })
        const { result: categories } = await createProductCategoriesWorkflow(container).run({
          input: { product_categories: [{ name: "Art", handle: "art", is_active: true }] },
        })
        await update(saree.product_id, { type_id: types[0]!.id })
        await update(owl.product_id, { type_id: types[1]!.id, category_ids: [categories[0]!.id] })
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
          image: { url: "https://media.example/kantha-saree-1.webp", alt: "Kantha saree" },
          price_paise: 320000,
          stock_nature: "small_batch",
          availability: "in_stock",
          available_quantity: 3,
          updated_at: expect.stringMatching(/^\d{4}-\d\d-\d\dT/),
        })
        expect(result.facets.type).toEqual([
          { key: "figurine", label: "Figurine", count: 1 },
          { key: "saree", label: "Saree", count: 1 },
        ])
        expect(result.facets.price.map(({ key, count }) => [key, count])).toEqual([
          ["under-1000", 0],
          ["1000-2999", 1],
          ["3000-9999", 1],
          ["10000-and-over", 0],
        ])
        expect(result.applied).toEqual({ category: null, type: [], price: [], sort: "newest" })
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
          category: "art",
          type: ["figurine"],
          price: [],
          sort: "price_asc",
        })
        expect(await read("?category=jewellery")).toMatchObject({ cards: [], total: 0 })
      })

      it("refuses a malformed query with 400", async () => {
        for (const query of ["sort=popular", "page=0", "page=x", "type=", "category="]) {
          const { status } = await get(`/store/catalog?${query}`)
          expect([query, status]).toEqual([query, 400])
        }
      })

      it("answers from its copy of the pieces until a change, and shows the change on the next read", async () => {
        await settled()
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
    })
  },
})
