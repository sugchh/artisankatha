import { createHash } from "node:crypto"
import { cp, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"

import {
  BUILT_IN_VALUES,
  // @ts-expect-error slice 70 brings a post's page
  BlogPostResponse,
  CatalogProductResponse,
  CatalogResult,
  PRICE_BANDS,
  // @ts-expect-error slice 75 brings a piece's reviews
  ReviewSectionResponse,
  // @ts-expect-error slice 71 brings a post's photographs
  bodyPhotos,
  lintClaims,
  resolveFacts,
  priceBandOf,
  readTypeMeta,
  slugify,
  toPaise,
  type CatalogProductDTO,
  type CatalogResultDTO,
  type ProductDetails,
} from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import {
  createCollectionsWorkflow,
  createProductsWorkflow,
  deleteProductsWorkflow,
  updateProductVariantsWorkflow,
  updateProductsWorkflow,
} from "@medusajs/medusa/core-flows"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import sharp from "sharp"

import { findWarehouseId } from "../../src/lib/warehouse"
import { CATALOG_MODULE } from "../../src/modules/catalog"
import {
  forgetShownPieces,
  loadPieces,
  loadShownPieces,
  shownPieces,
} from "../../src/modules/catalog/load"
import type CatalogModuleService from "../../src/modules/catalog/service"
import type { Piece } from "../../src/modules/catalog/shape"
import seed, { runSeed, type SeedRun } from "../../src/scripts/seed"
import seedPreview, { runSeedPreview, type PreviewRun } from "../../src/scripts/seed-preview"
import { runSetupStore } from "../../src/scripts/setup-store"
import {
  SeedCatalogueV1,
  seedFolder,
  seedVariants,
  type SeedCatalogue,
} from "../../src/seed/catalogue"
import { addListingValueWorkflow } from "../../src/workflows/catalog/listing-values"
import { importSeedPieceWorkflow } from "../../src/workflows/seed/import-seed-piece"
import { GOLDEN_FIXTURES, buildGoldenFixture, type BuiltFixture } from "../helpers/fixtures"
import { CATALOGUE, snapshot, type Snapshot } from "../helpers/snapshot"

jest.setTimeout(900_000)

// The seed of the old store's catalogue and its preview. The seam is runSeed: the booted
// container, the seed folder and a clock in; the catalogue, as drafts in their arrival batches, in
// the database, and the report printed out. The default export only refuses arguments and passes
// the committed folder, so medusa exec and this suite run one path. The env module refuses the
// seed in production before the script loads, with its own unit test. The preview runs on the
// seeded database through runSeedPreview, the same kind of seam. The seed uploads each photograph
// into the backend's static folder, so the file takes them away again at its end.
//
// The old store's file, with the store's own cases from seed-demo.spec.ts. A saved fact is the
// owner's word (ADR 0112), so its cases about demo sources, demo facts read as production reads
// them and the operator's checklist are deleted, and the lines of sources, of the old making
// method and of the origin confidence are gone. Two golden fixture cases named a source or
// production's reading of demo facts: they keep the rest of their point under a shorter name. The
// seed's report takes the checklist's place in the second run's case, and its run has no posts or
// reviews yet. A case that also read a later slice's part keeps running without it, and that part
// waits in a case of its own: the Blog's demo posts and topics with slice 72, the demo reviews
// with slices 73 and 75. The old case of the seven pieces hidden for want of a district is turned
// round: the owner named their districts on 15 December 2026, and a saved fact is the owner's word,
// so no seeded piece is hidden. The preview's cases forget the shop's copy first, since the suite
// puts the database back between cases, which no subscriber hears of. The last cases are the
// store's own: a piece seeded before the batches gets its batch, one the operator put in a
// collection keeps it, a piece with no item type or category gets its record's, and a piece whose
// facts were saved before the GST class or the place had a column, or with no days before dispatch,
// gets its record's (ADR 0117). An item type seeded before the plurals gets its own.

/** The demo posts' handles, newest first, as the Blog lists them. */
// @ts-expect-error slice 72 brings the demo posts
const demoHandles = (): string[] => DEMO_POSTS.map((post: { handle: string }) => post.handle)

// The M3 reference table, in catalogue.json's order: handle, craft, item type, category, price in
// rupees, photographs and the SKU a fresh database gets; the one record with an option lists a
// price and a SKU for each variant.
const M3_TABLE: readonly (readonly [
  string,
  string,
  string,
  string,
  number | readonly number[],
  number,
  string | readonly string[],
])[] = [
  ["bird-motif-lidded-basket", "sabai", "Basket", "home-and-living", 1250, 2, "SABAI-BSK-001"],
  ["ivory-bird-lotus-garden-saree", "kantha", "Saree", "textiles", 4800, 2, "KANTHA-SAR-001"],
  ["dokra-openwork-turtle", "dokra", "Figurine", "art", 2200, 3, "DOKRA-FIG-001"],
  ["sky-blue-floral-diary", "kantha", "Diary", "home-and-living", 750, 3, "KANTHA-DIA-001"],
  [
    "black-white-fish-pattern-teapot",
    "pattachitra",
    "Teapot",
    "home-and-living",
    1600,
    3,
    "PATT-TPT-001",
  ],
  ["blue-accent-lidded-basket", "sabai", "Basket", "home-and-living", 950, 2, "SABAI-BSK-002"],
  [
    "black-accent-square-lidded-basket",
    "sabai",
    "Basket",
    "home-and-living",
    1100,
    2,
    "SABAI-BSK-003",
  ],
  ["pink-rim-round-lidded-basket", "sabai", "Basket", "home-and-living", 950, 2, "SABAI-BSK-004"],
  ["pink-pattern-keepsake-basket", "sabai", "Basket", "home-and-living", 1250, 2, "SABAI-BSK-005"],
  ["four-colour-woven-basket-set", "sabai", "Basket", "home-and-living", 1450, 1, "SABAI-BSK-006"],
  [
    "multicolour-striped-lidded-basket",
    "sabai",
    "Basket",
    "home-and-living",
    1650,
    2,
    "SABAI-BSK-007",
  ],
  ["bird-vine-medallion-bedspread", "kantha", "Bedspread", "textiles", 6800, 2, "KANTHA-BED-001"],
  [
    "black-terracotta-pattern-diary",
    "kantha",
    "Diary",
    "home-and-living",
    700,
    2,
    "KANTHA-DIA-002",
  ],
  ["blue-coral-chevron-diary", "kantha", "Diary", "home-and-living", 750, 3, "KANTHA-DIA-003"],
  [
    "colourful-circle-pattern-diary",
    "kantha",
    "Diary",
    "home-and-living",
    800,
    3,
    "KANTHA-DIA-004",
  ],
  [
    "colourful-compass-pattern-diary",
    "kantha",
    "Diary",
    "home-and-living",
    800,
    3,
    "KANTHA-DIA-005",
  ],
  ["cream-brown-geometric-diary", "kantha", "Diary", "home-and-living", 700, 3, "KANTHA-DIA-006"],
  ["emerald-circle-pattern-diary", "kantha", "Diary", "home-and-living", 800, 3, "KANTHA-DIA-007"],
  ["forest-green-floral-diary", "kantha", "Diary", "home-and-living", 750, 3, "KANTHA-DIA-008"],
  ["mustard-blue-motif-diary", "kantha", "Diary", "home-and-living", 750, 3, "KANTHA-DIA-009"],
  [
    "black-bead-round-pendant-jewellery-set",
    "dokra",
    "Jewellery set",
    "jewellery",
    1450,
    3,
    "DOKRA-JWL-001",
  ],
  ["dokra-bullock-cart-figurine", "dokra", "Figurine", "art", 4200, 3, "DOKRA-FIG-002"],
  ["dokra-doli-procession-figurine", "dokra", "Figurine", "art", 4800, 3, "DOKRA-FIG-003"],
  ["owl-pendant-jewellery-set", "dokra", "Jewellery set", "jewellery", 1550, 3, "DOKRA-JWL-002"],
  ["dokra-reclining-antelope", "dokra", "Figurine", "art", 2600, 3, "DOKRA-FIG-004"],
  ["dokra-resting-book-reader", "dokra", "Figurine", "art", 2200, 3, "DOKRA-FIG-005"],
  ["dokra-reader-with-raised-feet", "dokra", "Figurine", "art", 2300, 3, "DOKRA-FIG-006"],
  ["red-black-bead-jewellery-set", "dokra", "Jewellery set", "jewellery", 1350, 3, "DOKRA-JWL-003"],
  ["dokra-sarathi-figurine", "dokra", "Figurine", "art", 5200, 3, "DOKRA-FIG-007"],
  [
    "sunwheel-pendant-jewellery-set",
    "dokra",
    "Jewellery set",
    "jewellery",
    1650,
    3,
    "DOKRA-JWL-004",
  ],
  [
    "painted-figural-hand-fan-set",
    "pattachitra",
    "Hand fan",
    "home-and-living",
    599,
    4,
    "PATT-FAN-001",
  ],
  ["openwork-woven-hat", "sabai", "Hat", "home-and-living", 750, 2, "SABAI-HAT-001"],
  ["black-floral-stripe-saree", "kantha", "Saree", "textiles", 3400, 3, "KANTHA-SAR-002"],
  ["black-white-floral-saree", "kantha", "Saree", "textiles", 4900, 3, "KANTHA-SAR-003"],
  ["cream-multicolour-floral-saree", "kantha", "Saree", "textiles", 4700, 3, "KANTHA-SAR-004"],
  ["fuchsia-grey-floral-saree", "kantha", "Saree", "textiles", 5200, 3, "KANTHA-SAR-005"],
  ["green-bird-bamboo-saree", "kantha", "Saree", "textiles", 4300, 3, "KANTHA-SAR-006"],
  ["indigo-geometric-saree", "kantha", "Saree", "textiles", 3800, 3, "KANTHA-SAR-007"],
  ["ivory-blue-floral-saree", "kantha", "Saree", "textiles", 4600, 3, "KANTHA-SAR-008"],
  ["ivory-indigo-story-motif-saree", "kantha", "Saree", "textiles", 5900, 2, "KANTHA-SAR-009"],
  ["ivory-magenta-orange-border-saree", "kantha", "Saree", "textiles", 4500, 3, "KANTHA-SAR-010"],
  ["ivory-mustard-border-saree", "kantha", "Saree", "textiles", 4500, 3, "KANTHA-SAR-011"],
  ["magenta-multicolour-floral-saree", "kantha", "Saree", "textiles", 5600, 2, "KANTHA-SAR-012"],
  ["peach-teal-floral-saree", "kantha", "Saree", "textiles", 3200, 3, "KANTHA-SAR-013"],
  ["purple-white-floral-saree", "kantha", "Saree", "textiles", 4700, 3, "KANTHA-SAR-014"],
  ["teal-magenta-floral-vine-saree", "kantha", "Saree", "textiles", 5100, 3, "KANTHA-SAR-015"],
  ["vermilion-floral-band-saree", "kantha", "Saree", "textiles", 3500, 3, "KANTHA-SAR-016"],
  [
    "yellow-floral-stripe-saree",
    "kantha",
    "Saree",
    "textiles",
    [3300, 3800],
    2,
    ["KANTHA-SAR-017", "KANTHA-SAR-018"],
  ],
  [
    "cream-pink-green-spectacle-case",
    "kantha",
    "Spectacle case",
    "home-and-living",
    550,
    3,
    "KANTHA-SPC-001",
  ],
  [
    "green-leaf-pattern-spectacle-case",
    "kantha",
    "Spectacle case",
    "home-and-living",
    550,
    3,
    "KANTHA-SPC-002",
  ],
  [
    "green-white-spectacle-case",
    "kantha",
    "Spectacle case",
    "home-and-living",
    500,
    3,
    "KANTHA-SPC-003",
  ],
  [
    "midnight-botanical-spectacle-case",
    "kantha",
    "Spectacle case",
    "home-and-living",
    600,
    3,
    "KANTHA-SPC-004",
  ],
  [
    "royal-blue-geometric-spectacle-case",
    "kantha",
    "Spectacle case",
    "home-and-living",
    550,
    3,
    "KANTHA-SPC-005",
  ],
  [
    "scarlet-spiral-spectacle-case",
    "kantha",
    "Spectacle case",
    "home-and-living",
    550,
    3,
    "KANTHA-SPC-006",
  ],
  [
    "terracotta-floral-spectacle-case",
    "kantha",
    "Spectacle case",
    "home-and-living",
    550,
    3,
    "KANTHA-SPC-007",
  ],
  [
    "white-geometric-spectacle-case",
    "kantha",
    "Spectacle case",
    "home-and-living",
    500,
    3,
    "KANTHA-SPC-008",
  ],
  ["blue-accent-oval-woven-tray", "sabai", "Tray", "home-and-living", 850, 2, "SABAI-TRY-001"],
  ["blue-cream-round-woven-tray", "sabai", "Tray", "home-and-living", 550, 2, "SABAI-TRY-002"],
  ["colourful-fish-motif-tray", "pattachitra", "Tray", "home-and-living", 1150, 2, "PATT-TRY-001"],
  ["orange-sunburst-woven-tray", "sabai", "Tray", "home-and-living", 650, 2, "SABAI-TRY-003"],
  ["yellow-brown-handled-woven-tray", "sabai", "Tray", "home-and-living", 900, 2, "SABAI-TRY-004"],
  ["black-cream-woven-tray", "sabai", "Tray", "home-and-living", 600, 2, "SABAI-TRY-005"],
  ["yellow-green-round-woven-tray", "sabai", "Tray", "home-and-living", 550, 2, "SABAI-TRY-006"],
  [
    "painted-figures-fish-utensil-pair",
    "pattachitra",
    "Utensil",
    "home-and-living",
    850,
    3,
    "PATT-UTN-001",
  ],
  [
    "painted-fish-conch-utensil-pair",
    "pattachitra",
    "Utensil",
    "home-and-living",
    850,
    3,
    "PATT-UTN-002",
  ],
  [
    "blue-green-face-painted-figure-wall-art",
    "pattachitra",
    "Wall hanging",
    "art",
    1200,
    1,
    "PATT-WAL-001",
  ],
  ["goddess-durga-wall-art", "chhau-mask-making", "Mask", "art", 2100, 1, "CHHAU-MSK-001"],
  ["kathakali-face-wall-art", "pattachitra", "Wall hanging", "art", 1400, 1, "PATT-WAL-002"],
  ["lord-jagannath-figure-wall-art", "pattachitra", "Wall hanging", "art", 1100, 1, "PATT-WAL-003"],
  ["round-lord-jagannath-wall-art", "pattachitra", "Wall hanging", "art", 950, 1, "PATT-WAL-004"],
  ["lord-krishna-wall-art", "chhau-mask-making", "Mask", "art", 2200, 1, "CHHAU-MSK-002"],
  ["painted-man-face-wall-art", "pattachitra", "Wall hanging", "art", 800, 1, "PATT-WAL-005"],
  ["painted-woman-face-wall-art", "pattachitra", "Wall hanging", "art", 800, 1, "PATT-WAL-006"],
]

/** What the SKU case reads of a seeded piece. */
type SeededRow = Readonly<{
  handle: string
  hs_code: string | null
  variants: readonly Readonly<{ sku: string | null; weight: number | null }>[]
  product_details: Readonly<Record<string, unknown>> | null
}>

/** What the stock case reads of a piece's stock. */
type SavedStock = Readonly<{
  id: string
  variants: readonly Readonly<{
    title: string
    manage_inventory: boolean
    inventory_items: readonly Readonly<{
      inventory: Readonly<{
        location_levels: readonly Readonly<{ location_id: string; stocked_quantity: number }>[]
      }>
    }>[]
  }>[]
}>

const SEED_FOLDER = seedFolder()
const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex")
const WALL_PIECES = M3_TABLE.filter((row) => row[2] === "Wall hanging").map((row) => row[0])

type ProductRow = {
  id: string
  handle: string
  status: string
  thumbnail: string | null
  type: { value: string } | null
  categories: { handle: string }[]
  images: { id: string; url: string; rank: number }[]
  variants: {
    variant_rank: number
    sku: string | null
    prices: { amount: number; currency_code: string }[]
  }[]
  product_details: ProductDetails | null
}

async function readProducts(container: MedusaContainer): Promise<Map<string, ProductRow>> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product",
    fields: [
      "id",
      "handle",
      "status",
      "thumbnail",
      "type.value",
      "categories.handle",
      "images.id",
      "images.url",
      "images.rank",
      "variants.variant_rank",
      "variants.sku",
      "variants.prices.amount",
      "variants.prices.currency_code",
      "product_details.*",
    ],
  })
  // Each row's variants by rank, which the seed gives in the file's order: Query returns them in
  // any order.
  return new Map(
    (data as unknown as ProductRow[]).map((row) => [
      row.handle,
      { ...row, variants: [...row.variants].sort((a, b) => a.variant_rank - b.variant_rank) },
    ])
  )
}

async function everything(container: MedusaContainer): Promise<Snapshot> {
  return { ...(await snapshot(container)), ...(await snapshot(container, CATALOGUE)) }
}

// A copy of the committed seed folder that a test may break.
async function copyOfSeedFolder(): Promise<string> {
  const folder = await mkdtemp(path.join(tmpdir(), "seed-"))
  await cp(SEED_FOLDER, folder, { recursive: true })
  return folder
}

/** The files in the backend's static folder, where the local file provider keeps uploads. */
const STATIC = path.join(process.cwd(), "static")
const staticFiles = async () => readdir(STATIC).catch(() => [] as string[])

medusaIntegrationTestRunner({
  moduleName: "seed",
  testSuite: ({ api, getContainer, dbUtils }) => {
    let container: MedusaContainer
    let info: jest.SpyInstance
    let stdout: jest.SpyInstance
    let uploads: jest.SpyInstance
    let staticBefore: Set<string>

    // What a run logs and what it prints to standard output (the report).
    const printed = () => [
      ...info.mock.calls.map((call) => String(call[0])),
      ...stdout.mock.calls.map((call) => String(call[0])),
    ]
    // Captures standard output, completing each write as the stream would.
    const captureStdout = () =>
      jest
        .spyOn(process.stdout, "write")
        .mockImplementation((_chunk: unknown, ...rest: unknown[]) => {
          const done = rest.find((argument) => typeof argument === "function")
          if (typeof done === "function") done()
          return true
        })
    const uploadedFiles = () =>
      uploads.mock.calls.reduce((sum, call) => sum + (call[0] as unknown[]).length, 0)
    // Each uploaded file's name and the sha256 of the bytes it carried.
    const uploadedHashes = () =>
      new Map(
        uploads.mock.calls
          .flatMap((call) => call[0] as { filename: string; content: string }[])
          .map((file) => [file.filename, sha256(Buffer.from(file.content, "base64"))])
      )
    // One run of the seed on the committed folder, its report kept off the test's output.
    const quietSeed = async (now = new Date()): Promise<SeedRun> => {
      const quiet = captureStdout()
      try {
        return await runSeed(container, { folder: SEED_FOLDER, now })
      } finally {
        quiet.mockRestore()
      }
    }

    beforeAll(async () => {
      staticBefore = new Set(await staticFiles())
    })

    afterAll(async () => {
      // Each seed photograph this file uploaded, under the provider's moment and its own name.
      const photographs = new Set(await readdir(path.join(SEED_FOLDER, "photos")))
      const added = (await staticFiles()).filter(
        (name) => !staticBefore.has(name) && photographs.has(name.replace(/^\d+-/, ""))
      )
      await Promise.all(added.map((name) => rm(path.join(STATIC, name), { force: true })))
    })

    beforeEach(() => {
      container = getContainer()
    })

    describe("refusals, before anything is written", () => {
      let folder: string

      beforeEach(async () => {
        folder = await copyOfSeedFolder()
        uploads = jest.spyOn(container.resolve(Modules.FILE), "createFiles")
      })

      afterEach(async () => {
        uploads.mockRestore()
        await rm(folder, { recursive: true, force: true })
      })

      const refusalOf = async (): Promise<string> => {
        try {
          await runSeed(container, { folder, now: new Date() })
        } catch (error) {
          return (error as Error).message
        }
        throw new Error("expected the seed to refuse")
      }

      it("refuses an extra, a missing and a changed photograph with seed_photo_mismatch", async () => {
        const before = await everything(container)
        const photos = path.join(folder, "photos")
        const [first, second] = (await readdir(photos)).sort()
        await writeFile(path.join(photos, "bird-motif-lidded-basket-3-000000000000.webp"), "extra")
        await rm(path.join(photos, first))
        await writeFile(path.join(photos, second), "changed")

        const message = await refusalOf()
        expect(message).toMatch(/^seed_photo_mismatch: /)
        expect(message).toContain(
          "bird-motif-lidded-basket-3-000000000000.webp: not among the photographs"
        )
        expect(message).toContain(`${first}: listed in catalogue.json but not in the folder`)
        expect(message).toContain(`${second}: its sha256 is not the one catalogue.json records`)
        expect(await everything(container)).toEqual(before)
        expect(uploads).not.toHaveBeenCalled()
      })

      it("refuses a claim the piece's facts do not support, with seed_catalogue_invalid", async () => {
        const before = await everything(container)
        const file = path.join(folder, "catalogue.json")
        const catalogue = SeedCatalogueV1.parse(
          JSON.parse(await readFile(file, "utf8"))
        ) as SeedCatalogue
        catalogue.products[3].description = "A handmade diary."
        await writeFile(file, JSON.stringify(catalogue))

        const message = await refusalOf()
        expect(message).toMatch(/^seed_catalogue_invalid: /)
        expect(message).toContain('sky-blue-floral-diary description: "handmade"')
        expect(await everything(container)).toEqual(before)
        expect(uploads).not.toHaveBeenCalled()
      })

      it("takes no arguments: there is no image mode and no import mode", async () => {
        for (const args of [["--images=placeholder"], ["--production-import"], ["dev"]]) {
          await expect(seed({ container, args })).rejects.toThrow("The seed takes no arguments")
        }
        expect(uploads).not.toHaveBeenCalled()
      })
    })

    describe("a fresh database, seeded twice", () => {
      const firstRunAt = new Date("2026-09-28T06:30:00Z")
      let first: SeedRun
      let second: SeedRun
      let firstPrinted: string[]
      let secondPrinted: string[]
      let firstUploads: number
      let firstUploadHashes: Map<string, string>
      let secondUploads: number
      let afterFirst: Snapshot
      let afterSecond: Snapshot
      let products: Map<string, ProductRow>
      let catalogue: SeedCatalogue
      let storeHeaders: { headers: Record<string, string> }

      beforeAll(async () => {
        container = getContainer()
        catalogue = SeedCatalogueV1.parse(
          JSON.parse(await readFile(path.join(SEED_FOLDER, "catalogue.json"), "utf8"))
        )
        const { publishableKey } = await runSetupStore(container, { appEnv: "test", check: false })
        storeHeaders = { headers: { "x-publishable-api-key": String(publishableKey) } }
        info = jest.spyOn(container.resolve(ContainerRegistrationKeys.LOGGER), "info")
        stdout = captureStdout()
        uploads = jest.spyOn(container.resolve(Modules.FILE), "createFiles")

        first = await runSeed(container, { folder: SEED_FOLDER, now: firstRunAt })
        firstPrinted = printed()
        firstUploads = uploadedFiles()
        firstUploadHashes = uploadedHashes()
        afterFirst = await everything(container)

        info.mockClear()
        stdout.mockClear()
        uploads.mockClear()
        // Five days later: nothing the run date decides may change either.
        second = await runSeed(container, {
          folder: SEED_FOLDER,
          now: new Date("2026-10-03T06:30:00Z"),
        })
        secondPrinted = printed()
        secondUploads = uploadedFiles()
        afterSecond = await everything(container)

        info.mockRestore()
        stdout.mockRestore()
        uploads.mockRestore()
        products = await readProducts(container)
        // Every test below starts from the seeded database.
        await dbUtils.snapshot()
      })

      it("uploads one image per photograph in the folder, each piece every photograph it lists", async () => {
        const files = await readdir(path.join(SEED_FOLDER, "photos"))
        expect(files).toHaveLength(182)
        const images = [...products.values()].flatMap((product) => product.images)
        expect(images).toHaveLength(files.length)
        expect(first.uploaded).toBe(182)
        expect(firstUploads).toBe(182)
        expect(firstPrinted).toContain("Uploaded 182 photographs")
        // The committed WebP files, uploaded as they are: nothing is converted.
        expect(files.filter((file) => file.endsWith(".webp"))).toHaveLength(182)
        expect(files.filter((file) => file.endsWith(".avif"))).toEqual([])
        const listed = catalogue.products.flatMap((product) => product.images)
        expect(firstUploadHashes).toEqual(
          new Map(listed.map((image) => [image.file, image.sha256]))
        )
        for (const entry of catalogue.products) {
          const product = products.get(entry.handle)
          expect(product?.images).toHaveLength(entry.images.length)
        }
        // No orphan and no missing file: each photograph is uploaded exactly
        // once, under its own name (the provider may prefix the key).
        for (const file of files) {
          expect([file, images.filter((image) => image.url.endsWith(`-${file}`)).length]).toEqual([
            file,
            1,
          ])
        }
      })

      it("ranks each piece's photographs by the index in their names, with alt text and the owner's provenance", async () => {
        for (const entry of catalogue.products) {
          const product = products.get(entry.handle) as ProductRow
          const details = product.product_details as ProductDetails
          const ranked = [...product.images].sort((a, b) => a.rank - b.rank)
          expect(ranked.map((image) => image.rank)).toEqual(entry.images.map((_, index) => index))
          ranked.forEach((image, index) => {
            const photo = entry.images[index]
            expect(image.url).toContain(photo.file)
            const note = details.image_notes.find((candidate) => candidate.image_id === image.id)
            expect(note).toEqual({
              image_id: image.id,
              alt: photo.alt,
              shot_type: index === 0 ? "hero" : photo.shot_type,
              is_actual_piece: true,
              source: "operator_photo",
              licence: "Owner's own photograph",
              credit: null,
              requires_attribution: false,
            })
            expect(note?.alt).not.toBe("")
            expect(note?.alt).not.toMatch(/\p{Pd}/u)
            expect(lintClaims(note?.alt ?? "", resolveFacts(details, BUILT_IN_VALUES))).toEqual([])
          })
          expect(product.thumbnail).toBe(ranked[0]?.url)
        }
      })

      it.skip("slice 72: writes the demo posts as drafts with their demo text, each once", async () => {
        // @ts-expect-error slice 72 brings the demo posts
        expect(first.posts).toEqual({ created: demoHandles(), preserved: [] })
        const { data: posts } = await container
          .resolve(ContainerRegistrationKeys.QUERY)
          .graph({ entity: "post", fields: ["handle", "title", "status", "published_at", "body"] })
        expect(posts.map((post) => post.handle).sort()).toEqual([...demoHandles()].sort())
        for (const post of posts) {
          expect(post).toMatchObject({ status: "draft", published_at: null })
          expect(post.body).toMatch(/^## /m)
        }
        const firstLines = (firstPrinted.find((line) => line.startsWith("Seed (")) as string).split(
          "\n"
        )
        expect(firstLines).toContain("  Demo posts created in this run: 6; preserved: 0")
        expect(firstLines).toContain(
          "  Demo posts are drafts, each with a cover copied from the seed photographs; seed:preview publishes them, and production gets none."
        )
        // The second run finds each by its handle.
        // @ts-expect-error slice 72 brings the demo posts
        expect(second.posts).toEqual({ created: [], preserved: demoHandles() })
        const secondLines = (
          secondPrinted.find((line) => line.startsWith("Seed (")) as string
        ).split("\n")
        expect(secondLines).toContain("  Demo posts created in this run: 0; preserved: 6")
      })

      it.skip("slice 72: writes the five demo topics the demo posts are filed under, each once, in their order (ADR-285)", async () => {
        const { data: topics } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "post_topic",
          fields: ["key", "name", "needs_source", "names_a_person"],
          pagination: { order: { rank: "ASC" } },
        })
        // Seeded twice: the second run finds each by its key.
        expect(topics).toEqual([
          { key: "makers", name: "Makers", needs_source: false, names_a_person: true },
          { key: "crafts", name: "Crafts", needs_source: true, names_a_person: false },
          { key: "care", name: "Care", needs_source: false, names_a_person: false },
          { key: "festivals", name: "Festivals", needs_source: true, names_a_person: false },
          {
            key: "from-the-stall",
            name: "From the stall",
            needs_source: false,
            names_a_person: false,
          },
        ])
        const keys = new Set(topics.map((topic) => topic.key))
        // @ts-expect-error slice 72 brings the demo posts
        for (const post of DEMO_POSTS) expect(keys).toContain(post.topic)
      })

      it.skip("slice 73: writes the demo reviews published, of the bedspread and four Kantha diaries, each piece's once", async () => {
        // @ts-expect-error slice 73 brings the demo reviews
        expect(first.reviews).toEqual({ created: DEMO_REVIEWS.length, preserved: 0 })
        const { data: reviews } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "review",
          fields: [
            "product_id",
            "status",
            "is_demo",
            "customer_id",
            "order_id",
            "line_item_id",
            "delivered_at",
            "sent_at",
            "published_at",
          ],
        })
        const handleOf = new Map([...products.values()].map((row) => [row.id, row.handle]))
        const perPiece: Record<string, number> = {}
        for (const review of reviews) {
          const handle = handleOf.get(review.product_id)!
          perPiece[handle] = (perPiece[handle] ?? 0) + 1
          expect(review).toMatchObject({
            status: "published",
            is_demo: true,
            customer_id: null,
            order_id: null,
            line_item_id: null,
          })
          // Delivered, then sent, then published, all before the run.
          const [delivered, sent, published] = [
            review.delivered_at,
            review.sent_at,
            review.published_at!,
          ].map((at) => new Date(at).getTime())
          expect(delivered).toBeLessThan(sent!)
          expect(sent).toBeLessThan(published!)
          expect(published).toBeLessThan(firstRunAt.getTime())
        }
        // More than 10 on the made-to-order bedspread, one on each of four
        // diaries, and none on any other craft.
        expect(perPiece).toEqual({
          "bird-vine-medallion-bedspread": 12,
          "sky-blue-floral-diary": 1,
          "forest-green-floral-diary": 1,
          "colourful-compass-pattern-diary": 1,
          "emerald-circle-pattern-diary": 1,
        })
        for (const handle of Object.keys(perPiece)) {
          expect([
            handle,
            catalogue.products.find((each) => each.handle === handle)?.craft_key,
          ]).toEqual([handle, "kantha"])
        }
        const firstLines = (firstPrinted.find((line) => line.startsWith("Seed (")) as string).split(
          "\n"
        )
        expect(firstLines).toContain("  Demo reviews created in this run: 16; preserved: 0")
        expect(firstLines).toContain(
          "  Demo reviews are published; they show once seed:preview publishes their pieces, and production gets none."
        )
        // The second run finds each piece's reviews by the piece.
        // @ts-expect-error slice 73 brings the demo reviews
        expect(second.reviews).toEqual({ created: 0, preserved: 16 })
        const secondLines = (
          secondPrinted.find((line) => line.startsWith("Seed (")) as string
        ).split("\n")
        expect(secondLines).toContain("  Demo reviews created in this run: 0; preserved: 16")
      })

      it.skip("slice 72: gives each demo post a cover copied from the seed photographs, and the Dokra post its figures", async () => {
        // Beside the pieces' 182, the demo posts' eight photographs, under the Blog's own prefix.
        expect(firstUploads).toBe(190)
        const { data: posts } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "post",
          fields: [
            "handle",
            "body",
            "cover_photo_id",
            "cover_alt",
            "cover_credit",
            "cover_licence",
            "cover_requires_attribution",
            "photos.id",
            "photos.file_id",
            "photos.url",
          ],
        })
        const images = new Map(
          catalogue.products
            .flatMap((product) => product.images)
            .map((image) => [image.file, image])
        )
        // The seed photograph a post photograph was copied from, by its name.
        const sourceOf = (photo: { file_id: string }) => {
          const name = /^blog\/\d+-(.+)$/.exec(photo.file_id)?.[1] as string
          return images.get(name)!
        }
        const covers = new Map(
          posts.map((post) => {
            const cover = post.photos.find(
              (photo: { id: string } | null) => photo?.id === post.cover_photo_id
            )!
            // Uploaded as committed, under the Blog's prefix.
            expect(firstUploadHashes.get(`blog/${sourceOf(cover).file}`)).toBe(
              sourceOf(cover).sha256
            )
            expect(post).toMatchObject({
              cover_alt: sourceOf(cover).alt,
              cover_credit: "",
              cover_licence: "Owner's own photograph",
              cover_requires_attribution: false,
            })
            return [post.handle, sourceOf(cover).file]
          })
        )
        expect(Object.fromEntries(covers)).toEqual({
          "how-a-dokra-figure-is-cast": "dokra-doli-procession-figurine-1-10e41c2cdc80.webp",
          "kantha-began-with-worn-out-saris": "ivory-indigo-story-motif-saree-1-40bf8966aa61.webp",
          "masks-for-chaitra-parva": "goddess-durga-wall-art-1-2119e392062a.webp",
          "where-sabai-grows": "four-colour-woven-basket-set-1-3fee949d3bea.webp",
          "what-each-old-kantha-was-for": "bird-vine-medallion-bedspread-1-aade91217fdb.webp",
          "how-a-chhau-mask-is-made": "lord-krishna-wall-art-1-6240611faae5.webp",
        })

        const dokra = posts.find((post) => post.handle === "how-a-dokra-figure-is-cast")!
        const placed = bodyPhotos(dokra.body).map(
          (line: { id: string; alt: string; caption: string }) => {
            const photo = dokra.photos.find(
              (candidate: { id: string } | null) => candidate?.id === line.id
            )!
            expect(line.alt).toBe(sourceOf(photo).alt)
            return [sourceOf(photo).file, line.caption]
          }
        )
        expect(placed).toEqual([
          ["dokra-bullock-cart-figurine-1-5538e6dc48bc.webp", "Dokra Bullock Cart Figurine."],
          ["dokra-resting-book-reader-1-898a272a2af2.webp", "Dokra Resting Book Reader."],
        ])
        expect(dokra.body).not.toContain("width=")
        expect(dokra.photos).toHaveLength(3)
      })

      it.skip("slice 72: has the Dokra post pick seed pieces by product id in its order, the sold turtle among them, and no other post any", async () => {
        const { data: posts } = await container
          .resolve(ContainerRegistrationKeys.QUERY)
          .graph({ entity: "post", fields: ["handle", "pieces"] })
        const handleOf = new Map(
          [...products.values()].map((product) => [product.id, product.handle])
        )
        const picked = (post: { pieces: unknown[] }) =>
          post.pieces.map((id) => handleOf.get(id as string))
        expect(Object.fromEntries(posts.map((post) => [post.handle, picked(post)]))).toEqual({
          "how-a-dokra-figure-is-cast": [
            "dokra-bullock-cart-figurine",
            "dokra-openwork-turtle",
            "dokra-sarathi-figurine",
            "dokra-reclining-antelope",
            "dokra-reader-with-raised-feet",
          ],
          "kantha-began-with-worn-out-saris": [],
          "masks-for-chaitra-parva": [],
          "where-sabai-grows": [],
          "what-each-old-kantha-was-for": [],
          "how-a-chhau-mask-is-made": [],
        })
      })

      it("matches the M3 reference table, and a fresh database gets the table's SKUs", async () => {
        expect(catalogue.products.map((product) => product.handle)).toEqual(
          M3_TABLE.map((row) => row[0])
        )
        for (const [handle, craft, type, category, price, photos, sku] of M3_TABLE) {
          const product = products.get(handle) as ProductRow
          expect({
            handle,
            craft: product.product_details?.craft_key,
            type: product.type?.value,
            categories: product.categories.map((row) => row.handle),
            price: product.variants.map((variant) =>
              variant.prices.map((row) => [row.amount, row.currency_code])
            ),
            photos: product.images.length,
            sku: product.variants.map((variant) => variant.sku),
            ranks: product.variants.map((variant) => variant.variant_rank),
          }).toEqual({
            handle,
            craft,
            type,
            categories: [category],
            price: [price].flat().map((amount) => [[amount, "inr"]]),
            photos,
            sku: [sku].flat(),
            // Ranked in the table's order, as Admin's product form ranks them.
            ranks: [sku].flat().map((_, index) => index),
          })
        }
        expect(WALL_PIECES.map((handle) => products.get(handle)?.variants[0]?.sku)).toEqual([
          "PATT-WAL-001",
          "PATT-WAL-002",
          "PATT-WAL-003",
          "PATT-WAL-004",
          "PATT-WAL-005",
          "PATT-WAL-006",
        ])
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
          state_code: "in-wb",
          district: "Jhargram",
          dispatch_days_min: 1,
          dispatch_days_max: 2,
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

      it("changes nothing and uploads nothing on the second run", async () => {
        expect(afterSecond).toEqual(afterFirst)
        expect(second).toEqual({
          created: [],
          preserved: M3_TABLE.map((row) => row[0]),
          filled: [],
          uploaded: 0,
        })
        expect(secondUploads).toBe(0)
        expect(secondPrinted).toContain("Uploaded 0 photographs")
        const secondLines = (
          secondPrinted.find((line) => line.startsWith("Seed (")) as string
        ).split("\n")
        expect(secondLines).toContain("  Products created in this run: 0; preserved: 73")
        expect(secondLines).toContain("  Preserved products filled in: 0")
        expect(secondLines).toContain("  Photographs uploaded in this run: 0")
        expect(secondLines).toContain(
          "  The publish gate on the 73 seeded products: 0 shown on the store, 73 ready to publish, 0 not ready, 0 published but hidden"
        )
      })

      it("changes nothing on a second run", async () => {
        const before = await snapshot(container, CATALOGUE)
        await quietSeed()
        expect(await snapshot(container, CATALOGUE)).toEqual(before)
      })

      it("undoes a piece whole when a later step fails: no draft, stock or upload is left", async () => {
        const before = await snapshot(container, CATALOGUE)
        const warehouseId = await findWarehouseId(
          container.resolve(ContainerRegistrationKeys.QUERY)
        )
        const basket = (products.get("bird-motif-lidded-basket") as ProductRow)
          .product_details as ProductDetails
        const photo = await sharp({
          create: { width: 4, height: 4, channels: 3, background: "#c3502b" },
        })
          .webp()
          .toBuffer()
        const deleted = jest.spyOn(container.resolve(Modules.FILE), "deleteFiles")
        try {
          const { errors } = await importSeedPieceWorkflow(container).run({
            input: {
              files: [
                {
                  filename: "compensation-check-1.webp",
                  mimeType: "image/webp",
                  content: photo.toString("base64"),
                  access: "public",
                },
              ],
              product: {
                title: "Compensation check",
                handle: "compensation-check",
                status: "draft",
                options: [{ title: "Variant", values: ["Standard"] }],
                variants: [
                  {
                    title: "Standard",
                    options: { Variant: "Standard" },
                    manage_inventory: true,
                    prices: [{ amount: 100, currency_code: "inr" }],
                  },
                ],
              },
              location_id: warehouseId as string,
              quantities: { Standard: 1 },
              // A material no vocabulary holds: the details step refuses it
              // after the uploads, the product and its stock level exist.
              details: {
                ...basket,
                image_notes: basket.image_notes.slice(0, 1),
                materials: ["unobtainium"],
              } as unknown as ProductDetails,
            },
            throwOnError: false,
          })
          expect(errors).not.toHaveLength(0)
          expect(deleted).toHaveBeenCalledTimes(1)
        } finally {
          deleted.mockRestore()
        }
        expect(await snapshot(container, CATALOGUE)).toEqual(before)
      })

      it("recreates a deleted piece with fresh uploads, and preserves the rest", async () => {
        const basket = products.get("bird-motif-lidded-basket") as ProductRow
        await deleteProductsWorkflow(container).run({ input: { ids: [basket.id] } })
        const spy = jest.spyOn(container.resolve(Modules.FILE), "createFiles")
        try {
          const run = await quietSeed(firstRunAt)
          expect(run.created).toEqual(["bird-motif-lidded-basket"])
          expect(run.preserved).toHaveLength(72)
          expect(run.uploaded).toBe(2)
          expect(spy.mock.calls.flatMap((call) => [call[0]].flat())).toHaveLength(2)
        } finally {
          spy.mockRestore()
        }
        const recreated = (await readProducts(container)).get("bird-motif-lidded-basket")
        expect(recreated?.id).not.toBe(basket.id)
        expect(recreated?.status).toBe("draft")
        expect(recreated?.images).toHaveLength(2)
      })

      it("dates the arrival batches from the first run", async () => {
        const batches = Object.fromEntries(
          (
            afterSecond.product_collection as { handle: string; metadata: { arrived_on: string } }[]
          ).map((collection) => [collection.handle, collection.metadata.arrived_on])
        )
        expect(batches).toEqual({
          "arrived-kantha": "2026-09-25",
          "arrived-sabai": "2026-09-16",
          "arrived-dokra": "2026-09-02",
          "arrived-pattachitra": "2026-08-09",
        })
        expect(afterFirst.product_type).toHaveLength(22)
        expect(afterFirst.product_category).toHaveLength(4)
      })

      it("gives each item type its SKU code and its plural, as a listing of one type counts it", async () => {
        const types = afterFirst.product_type as { value: string; metadata: unknown }[]
        const metadataOf = (value: string) => types.find((type) => type.value === value)?.metadata
        expect(metadataOf("Diary")).toEqual({ v: 1, sku_code: "DIA", plural: "diaries" })
        expect(metadataOf("Spectacle case")).toEqual({
          v: 1,
          sku_code: "SPC",
          plural: "spectacle cases",
        })
        for (const type of types) expect(readTypeMeta(type.metadata)?.plural).toMatch(/^[a-z ]+s$/)
      })

      it("gives an item type seeded before the plurals its own, keeps what the operator wrote, and changes nothing more", async () => {
        const types = container.resolve(Modules.PRODUCT)
        const read = async (value: string) => (await types.listProductTypes({ value }))[0]!
        const diary = await read("Diary")
        const saree = await read("Saree")
        // As a store seeded before lesson 112 holds the first, with a SKU code and a note of the
        // operator's own. Medusa adds what a save names to the metadata, and an empty text takes a
        // key out.
        await types.updateProductTypes(diary.id, {
          metadata: { sku_code: "DRY", note: "Cloth bound", plural: "" },
        })
        expect((await read("Diary")).metadata).toEqual({
          v: 1,
          sku_code: "DRY",
          note: "Cloth bound",
        })
        await types.updateProductTypes(saree.id, { metadata: { plural: "saris" } })

        await quietSeed()

        expect((await read("Diary")).metadata).toEqual({
          v: 1,
          sku_code: "DRY",
          note: "Cloth bound",
          plural: "diaries",
        })
        expect((await read("Saree")).metadata).toEqual({ v: 1, sku_code: "SAR", plural: "saris" })
        const filled = await snapshot(container, CATALOGUE)
        await quietSeed()
        expect(await snapshot(container, CATALOGUE)).toEqual(filled)
      })

      it("writes the 2026 national holidays", async () => {
        const [store] = afterFirst.store as { metadata: Record<string, unknown> }[]
        expect(store?.metadata).toMatchObject({
          v: 3,
          dispatch_holidays: "2026-01-26, 2026-08-15, 2026-10-02",
        })
      })

      describe("then previewed with seed-preview, twice", () => {
        const HAND_MADE = "a-piece-entered-by-hand"
        let seeded: Snapshot
        let firstPreview: PreviewRun
        let secondPreview: PreviewRun
        let afterFirstPreview: Snapshot
        let afterSecondPreview: Snapshot
        let firstPreviewPrinted: string[]
        let secondPreviewPrinted: string[]
        let updated: string[]
        let pieces: Piece[]

        // The products as the preview must leave them: the same rows, with only the status and
        // the timestamps moved.
        const beyondStatus = (state: Snapshot) => ({
          ...state,
          product: (state.product as Record<string, unknown>[]).map(
            ({ status: _status, updated_at: _updated, ...rest }) => rest
          ),
        })

        beforeAll(async () => {
          // The seeded database, and a draft the developer entered by hand.
          await dbUtils.restore()
          await createProductsWorkflow(container).run({
            input: {
              products: [
                {
                  title: "A piece entered by hand",
                  handle: HAND_MADE,
                  status: "draft",
                  options: [{ title: "Variant", values: ["Standard"] }],
                  variants: [
                    {
                      title: "Standard",
                      options: { Variant: "Standard" },
                      prices: [{ amount: 900, currency_code: "inr" }],
                    },
                  ],
                },
              ],
            },
          })
          seeded = await everything(container)
          const emit = jest.spyOn(container.resolve(Modules.EVENT_BUS), "emit")
          stdout = captureStdout()
          try {
            firstPreview = await runSeedPreview(container, { folder: SEED_FOLDER })
            firstPreviewPrinted = stdout.mock.calls.map((call) => String(call[0]))
            afterFirstPreview = await everything(container)
            updated = emit.mock.calls
              .flatMap((call) => [call[0]].flat() as { name: string; data: { id: string } }[])
              .filter((event) => event.name === "product.updated")
              .map((event) => event.data.id)
            stdout.mockClear()
            secondPreview = await runSeedPreview(container, { folder: SEED_FOLDER })
            secondPreviewPrinted = stdout.mock.calls.map((call) => String(call[0]))
            afterSecondPreview = await everything(container)
          } finally {
            emit.mockRestore()
            stdout.mockRestore()
          }
          pieces = await loadPieces(
            container.resolve(ContainerRegistrationKeys.QUERY),
            [...products.values()].map((product) => product.id)
          )
          // Every test below starts from the previewed database.
          await dbUtils.snapshot()
        })

        // The database was put back, which no subscriber hears of, so the shop's copy goes too.
        beforeEach(async () => {
          await forgetShownPieces(container)
        })

        // Every page of the unfiltered listing.
        const listing = async (): Promise<CatalogResultDTO[]> => {
          const pages: CatalogResultDTO[] = []
          for (let page = 1; page === 1 || page <= (pages[0]?.page_count ?? 0); page += 1) {
            const { data } = await api.get(`/store/catalog?page=${page}`, storeHeaders)
            pages.push(CatalogResult.parse(data))
          }
          return pages
        }

        // One piece's product page DTO.
        const productPage = async (handle: string): Promise<CatalogProductDTO> => {
          const { data } = await api.get(`/store/catalog/products/${handle}`, storeHeaders)
          return CatalogProductResponse.parse(data)
        }

        it("carries the four demo states the product page renders, as the owner decided on 2026-09-29 (issue #23)", async () => {
          const saree = await productPage("yellow-floral-stripe-saree")
          expect(saree.facts.stock_nature).toBe("small_batch")
          expect(saree.variants).toEqual([
            expect.objectContaining({
              title: "Not included",
              sku: "KANTHA-SAR-017",
              price_paise: toPaise(3300),
              options: [{ title: "Blouse piece", value: "Not included" }],
              availability: "in_stock",
              available_quantity: 3,
            }),
            expect.objectContaining({
              title: "Included",
              sku: "KANTHA-SAR-018",
              price_paise: toPaise(3800),
              options: [{ title: "Blouse piece", value: "Included" }],
              availability: "sold_out",
              available_quantity: 0,
            }),
          ])

          const bedspread = await productPage("bird-vine-medallion-bedspread")
          expect(bedspread.facts).toMatchObject({
            stock_nature: "made_to_order",
            dispatch_days_min: 21,
            dispatch_days_max: 28,
            cod_eligible: false,
            returnable: false,
          })
          expect(bedspread.variants).toMatchObject([
            { sku: "KANTHA-BED-001", availability: "made_to_order", available_quantity: 3 },
          ])

          const fan = await productPage("painted-figural-hand-fan-set")
          expect(fan.product.title).toBe("Painted Figural Hand Fan")
          expect(fan.facts).toMatchObject({
            is_assorted: true,
            assorted_note: "One fan, design chosen by us; the photographs show the range",
            whats_included: { items: [{ quantity: 1, item: "hand fan" }], excludes: [] },
          })
          expect(fan.variants).toMatchObject([
            {
              sku: "PATT-FAN-001",
              price_paise: toPaise(599),
              availability: "in_stock",
              available_quantity: 3,
            },
          ])

          const turtle = await productPage("dokra-openwork-turtle")
          expect(turtle.facts.stock_nature).toBe("one_of_a_kind")
          expect(turtle.variants).toMatchObject([
            { sku: "DOKRA-FIG-001", availability: "sold_out", available_quantity: 0 },
          ])
        })

        it("publishes every seeded draft through the product update workflow and changes nothing else", async () => {
          const statuses = new Map(
            (afterFirstPreview.product as { handle: string; status: string }[]).map((row) => [
              row.handle,
              row.status,
            ])
          )
          for (const [handle] of M3_TABLE)
            expect([handle, statuses.get(handle)]).toEqual([handle, "published"])
          // A product the developer entered by hand is left alone.
          expect(statuses.get(HAND_MADE)).toBe("draft")
          // Admin's Publish path: one product.updated event per seeded piece.
          expect(new Set(updated)).toEqual(new Set([...products.values()].map((row) => row.id)))
          // No fact, no price, no stock and no image moved.
          expect(beyondStatus(afterFirstPreview)).toEqual(beyondStatus(seeded))
          expect(afterFirstPreview.product_details).toEqual(seeded.product_details)
          expect(firstPreview.published).toEqual(M3_TABLE.map((row) => row[0]))
          expect(firstPreview.already).toEqual([])
        })

        it.skip("slice 72: publishes the demo posts through the publish workflow, the first listed the newest, and the store reads each", async () => {
          // @ts-expect-error slice 72 brings the demo posts
          expect(firstPreview.posts).toEqual({ published: demoHandles(), already: [] })
          const dates: string[] = []
          for (const handle of demoHandles()) {
            const { status, data } = await api.get(`/store/blog/posts/${handle}`, {
              ...storeHeaders,
              validateStatus: () => true,
            })
            expect([handle, status]).toEqual([handle, 200])
            dates.push(BlogPostResponse.parse(data).post.published_at)
          }
          expect([...dates].sort().reverse()).toEqual(dates)
          expect(new Set(dates).size).toBe(dates.length)
          // The second run finds each published, and both reports say so.
          // @ts-expect-error slice 72 brings the demo posts
          expect(secondPreview.posts).toEqual({ published: [], already: demoHandles() })
          const report = (output: string[]) =>
            (output.find((text) => text.startsWith("Seed preview")) as string).split("\n")
          expect(report(firstPreviewPrinted)).toContain(
            "  Demo posts published in this run: 6; already published: 0"
          )
          expect(report(secondPreviewPrinted)).toContain(
            "  Demo posts published in this run: 0; already published: 6"
          )
        })

        it.skip("slice 75: shows the demo reviews once their pieces are published: a diary's with the craft's fill, the bedspread's average, and no section on a Dokra piece", async () => {
          const section = async (handle: string) => {
            const { status, data } = await api.get(
              `/store/catalog/products/${handle}/review-section`,
              { ...storeHeaders, validateStatus: () => true }
            )
            expect([handle, status]).toEqual([handle, 200])
            return ReviewSectionResponse.parse(data).section
          }

          const diary = await section("sky-blue-floral-diary")
          expect(diary!.own).toMatchObject({ count: 1, reviews: [{ byline: "Meera, Kolkata" }] })
          // The bedspread's twelve and the other three diaries' fill it.
          expect(diary!.craft.count).toBe(15)
          expect(diary!.craft.reviews).toHaveLength(2)
          expect(diary!.total).toBe(16)
          const bedspread = await section("bird-vine-medallion-bedspread")
          // Seven 5s, three 4s, a 3 and a 2: 52 from 12.
          expect(bedspread!.average).toEqual({ rating: 4.3, count: 12 })
          expect(bedspread!.craft).toEqual({ count: 0, reviews: [] })
          // The piece page's budget row, a Kantha saree, shows the craft's.
          expect((await section("yellow-floral-stripe-saree"))!.own.count).toBe(0)
          expect(await section("dokra-bullock-cart-figurine")).toBeNull()
        })

        it("changes nothing on the second run", () => {
          expect(afterSecondPreview).toEqual(afterFirstPreview)
          expect(secondPreview).toEqual({
            published: [],
            already: M3_TABLE.map((row) => row[0]),
          })
        })

        it("hides no seeded piece: the seven the old store hid for want of a district have the one the owner named", () => {
          const districtOf = (handle: string) => products.get(handle)?.product_details?.district
          expect(WALL_PIECES.map(districtOf)).toEqual(WALL_PIECES.map(() => "Paschim Medinipur"))
          expect(districtOf("openwork-woven-hat")).toBe("Jhargram")
          const hidden = pieces.filter((piece) => !piece.readiness.publishable)
          expect(hidden.map((piece) => piece.row.handle)).toEqual([])
        })

        it("serves exactly the seeded pieces whose readiness has no blocker, less the sold one, with the facet counts they make", async () => {
          // A sold piece stays shown on its own page and leaves the listings.
          const sold = new Set(
            catalogue.products
              .filter((product) => seedVariants(product).every((variant) => variant.quantity === 0))
              .map((product) => product.handle)
          )
          expect([...sold]).toEqual(["dokra-openwork-turtle"])
          const shown = pieces
            .filter((piece) => piece.readiness.publishable && !sold.has(piece.row.handle))
            .map((piece) => products.get(piece.row.handle) as ProductRow)
          const pages = await listing()
          const served = pages.flatMap((page) => page.cards.map((card) => card.handle))
          expect(served.sort()).toEqual(shown.map((row) => row.handle).sort())
          expect(pages[0]?.total).toBe(shown.length)

          const counted = (key: (row: ProductRow) => string) => {
            const counts: Record<string, number> = {}
            for (const row of shown) counts[key(row)] = (counts[key(row)] ?? 0) + 1
            return counts
          }
          const facet = (values: { key: string; count: number }[]) =>
            Object.fromEntries(values.map((value) => [value.key, value.count]))
          const { facets } = pages[0] as CatalogResultDTO
          expect(facet(facets.craft)).toEqual(
            counted((row) => String(row.product_details?.craft_key))
          )
          expect(facet(facets.type)).toEqual(counted((row) => slugify(String(row.type?.value))))
          // The price facet lists its four bands, a band with no piece at zero (ADR-150).
          expect(facet(facets.price)).toEqual({
            ...Object.fromEntries(PRICE_BANDS.map((band) => [band.key, 0])),
            ...counted((row) => priceBandOf(toPaise(row.variants[0]?.prices[0]?.amount ?? 0)).key),
          })
        })

        it("prints what it published, what the store shows and what stays hidden, with the blockers", () => {
          const report = (output: string[]) =>
            (output.find((text) => text.startsWith("Seed preview")) as string).split("\n")
          const shown = pieces.filter((piece) => piece.readiness.publishable).length
          const first = report(firstPreviewPrinted)
          expect(first).toContain(
            `  Published in this run: ${M3_TABLE.length}; already published: 0`
          )
          expect(first).toContain(`  Shown on the store: ${shown} of ${M3_TABLE.length}`)
          expect(first).toContain(
            `  Published but hidden from the store: ${M3_TABLE.length - shown}`
          )
          for (const piece of pieces.filter((candidate) => !candidate.readiness.publishable)) {
            const { handle } = piece.row
            const sku = piece.row.variants[0]?.sku
            const line = first.find((text) => text.startsWith(`    ${sku}  ${handle}: `))
            for (const blocker of piece.readiness.blockers) expect(line).toContain(blocker.message)
          }
          expect(report(secondPreviewPrinted)).toContain(
            `  Published in this run: 0; already published: ${M3_TABLE.length}`
          )
        })

        it("takes no arguments", async () => {
          await expect(seedPreview({ container, args: ["--all"] })).rejects.toThrow(
            "The seed preview takes no arguments"
          )
        })

        it("shows every one of its 73 pieces, each passing the publish gate", async () => {
          const query = container.resolve(ContainerRegistrationKeys.QUERY)
          const ids = [...products.values()].map((product) => product.id)
          const held = (await loadPieces(query, ids)).flatMap((piece) =>
            piece.readiness.publishable
              ? []
              : [
                  `${piece.row.handle}: ${piece.readiness.blockers.map((one) => one.code).join(", ")}`,
                ]
          )

          expect(ids).toHaveLength(73)
          expect(held).toEqual([])
          expect(await loadShownPieces(query)).toHaveLength(73)
        })

        it("gives a piece seeded before 6 December its stock, managed and at the studio, and shows it", async () => {
          const query = container.resolve(ContainerRegistrationKeys.QUERY)
          const warehouseId = await findWarehouseId(query)
          const read = async (): Promise<SavedStock> => {
            const { data } = await query.graph({
              entity: "product",
              fields: [
                "id",
                "variants.title",
                "variants.manage_inventory",
                "variants.inventory_items.inventory.location_levels.location_id",
                "variants.inventory_items.inventory.location_levels.stocked_quantity",
              ],
              filters: { handle: "yellow-floral-stripe-saree" },
            })
            return data[0] as unknown as SavedStock
          }
          // Each variant's stock management and its stock at the studio, by the variant's name.
          const stockOf = (piece: SavedStock) =>
            piece.variants
              .map((variant) => ({
                title: variant.title,
                managed: variant.manage_inventory,
                at_studio: variant.inventory_items.flatMap(({ inventory }) =>
                  inventory.location_levels
                    .filter((level) => level.location_id === warehouseId)
                    .map((level) => level.stocked_quantity)
                ),
              }))
              .sort((a, b) => a.title.localeCompare(b.title))
          const seededPiece = await read()
          // The seed before 6 December made each variant without stock management, and kept no stock.
          await updateProductVariantsWorkflow(container).run({
            input: {
              selector: { product_id: seededPiece.id },
              update: { manage_inventory: false },
            },
          })
          const [hidden] = await loadPieces(query, [seededPiece.id])
          expect(hidden?.readiness.blockers.map((blocker) => blocker.code)).toContain(
            "manage_inventory_off"
          )
          const shows = async () =>
            (await shownPieces(container)).some((piece) => piece.card.id === seededPiece.id)
          // The shop's copy now holds the store without the saree, so the run must forget it.
          expect(await shows()).toBe(false)

          await quietSeed()

          const [piece] = await loadPieces(query, [seededPiece.id])
          expect(piece?.readiness.verdict).toBe("shown")
          expect(stockOf(await read())).toEqual(stockOf(seededPiece))
          expect(await shows()).toBe(true)
        })

        it("puts a published piece seeded before the batches in its batch, keeps a piece the operator moved to another collection, and changes nothing else", async () => {
          const lost = products.get("bird-motif-lidded-basket") as ProductRow
          const moved = products.get("sky-blue-floral-diary") as ProductRow
          // Seeded and published before the batches, so in no collection; and moved by the
          // operator to a collection of their own.
          const {
            result: [own],
          } = await createCollectionsWorkflow(container).run({
            input: { collections: [{ title: "The operator's pick", handle: "operators-pick" }] },
          })
          await updateProductsWorkflow(container).run({
            input: { selector: { id: lost.id }, update: { collection_id: null } },
          })
          await updateProductsWorkflow(container).run({
            input: { selector: { id: moved.id }, update: { collection_id: own.id } },
          })
          const before = await everything(container)

          const run = await quietSeed()

          const after = await everything(container)
          const rows = after.product as {
            id: string
            status: string
            collection_id: string | null
          }[]
          const sabai = (after.product_collection as { id: string; handle: string }[]).find(
            (collection) => collection.handle === "arrived-sabai"
          )
          expect(run.filled).toEqual([{ handle: lost.handle, filled: ["arrival batch"] }])
          expect(rows.find((row) => row.id === lost.id)).toMatchObject({
            collection_id: sabai?.id,
            status: "published",
          })
          expect(rows.find((row) => row.id === moved.id)?.collection_id).toBe(own.id)
          // Apart from the one piece's batch and the moment it changed, nothing moved.
          const apart = (state: Snapshot) => ({
            ...state,
            product: (state.product as { id: string }[]).map((row) =>
              row.id === lost.id
                ? { ...row, collection: null, collection_id: null, updated_at: null }
                : row
            ),
          })
          expect(apart(after)).toEqual(apart(before))
        })

        it("gives a published piece with no item type or category its record's, so the gate shows it again", async () => {
          const query = container.resolve(ContainerRegistrationKeys.QUERY)
          const bare = products.get("blue-accent-lidded-basket") as ProductRow
          await updateProductsWorkflow(container).run({
            input: { selector: { id: bare.id }, update: { type_id: null, category_ids: [] } },
          })
          const [hidden] = await loadPieces(query, [bare.id])
          expect(hidden?.readiness.verdict).toBe("published_but_hidden")

          const run = await quietSeed()

          expect(run.filled).toEqual([{ handle: bare.handle, filled: ["item type", "category"] }])
          const [piece] = await loadPieces(query, [bare.id])
          expect(piece?.row.type?.value).toBe("Basket")
          expect(piece?.row.categories?.map((category) => category?.handle)).toEqual([
            "home-and-living",
          ])
          expect(piece?.readiness.verdict).toBe("shown")
        })

        it("gives a published piece whose facts have no GST class its record's, and keeps every other fact", async () => {
          const query = container.resolve(ContainerRegistrationKeys.QUERY)
          const catalog = container.resolve<CatalogModuleService>(CATALOG_MODULE)
          const saree = products.get("yellow-floral-stripe-saree") as ProductRow
          // As a piece seeded before lesson 109 holds it: its facts, with no GST class.
          const [saved] = await catalog.listProductDetails({ product_id: saree.id })
          await catalog.updateProductDetails({ id: saved!.id, gst_rate_class: null })
          const [hidden] = await loadPieces(query, [saree.id])
          expect(hidden?.readiness.blockers.map((blocker) => blocker.code)).toEqual([
            "gst_rate_class_missing",
          ])

          const run = await quietSeed()

          expect(run.filled).toEqual([{ handle: saree.handle, filled: ["GST rate class"] }])
          const [filled] = await catalog.listProductDetails({ product_id: saree.id })
          expect(filled).toEqual({ ...saved, updated_at: expect.any(Date) })
          const [piece] = await loadPieces(query, [saree.id])
          expect(piece?.readiness.verdict).toBe("shown")
        })

        it("places a published piece saved before the place had its columns, and keeps what the operator typed of another's", async () => {
          const query = container.resolve(ContainerRegistrationKeys.QUERY)
          const catalog = container.resolve<CatalogModuleService>(CATALOG_MODULE)
          const placeless = products.get("openwork-woven-hat") as ProductRow
          const typed = products.get("yellow-floral-stripe-saree") as ProductRow
          const half = products.get("sky-blue-floral-diary") as ProductRow
          const rowOf = async (piece: ProductRow) =>
            (await catalog.listProductDetails({ product_id: piece.id }))[0]!
          const saved = await rowOf(placeless)
          // As a piece saved before lesson 112 holds it; one whose place the operator typed whole;
          // and one of which they typed the state alone.
          await catalog.updateProductDetails([
            { id: saved.id, state_code: null, district: null },
            { id: (await rowOf(typed)).id, district: "Bolpur, Birbhum", cluster: "Nanoor" },
            { id: (await rowOf(half)).id, state_code: "in-od", district: null },
          ])
          const [hidden] = await loadPieces(query, [placeless.id])
          expect(hidden?.readiness.verdict).toBe("published_but_hidden")
          expect(hidden?.readiness.blockers.map((blocker) => blocker.code)).toEqual([
            "state_code_missing",
            "district_missing",
          ])

          const run = await quietSeed()

          expect(run.filled).toEqual([{ handle: placeless.handle, filled: ["place"] }])
          expect(await rowOf(placeless)).toEqual({ ...saved, updated_at: expect.any(Date) })
          const [placed] = await loadPieces(query, [placeless.id])
          expect(placed?.readiness.verdict).toBe("shown")
          expect(await rowOf(typed)).toMatchObject({
            district: "Bolpur, Birbhum",
            cluster: "Nanoor",
          })
          // A record's district never joins a state the operator typed: the piece waits for theirs.
          expect(await rowOf(half)).toMatchObject({ state_code: "in-od", district: null })
          const [waiting] = await loadPieces(query, [half.id])
          expect(waiting?.readiness.blockers.map((blocker) => blocker.code)).toEqual([
            "district_missing",
          ])
          expect((await quietSeed()).filled).toEqual([])
        })

        it("gives a published piece with no days before dispatch its record's, and keeps what the operator typed", async () => {
          const catalog = container.resolve<CatalogModuleService>(CATALOG_MODULE)
          const ready = products.get("sky-blue-floral-diary") as ProductRow
          const typed = products.get("bird-motif-lidded-basket") as ProductRow
          const half = products.get("openwork-woven-hat") as ProductRow
          const toOrder = products.get("red-black-bead-jewellery-set") as ProductRow
          const rowOf = async (piece: ProductRow) =>
            (await catalog.listProductDetails({ product_id: piece.id }))[0]!
          const saved = await rowOf(ready)
          // As a piece seeded before lesson 112 holds it; one whose days the operator typed; one of
          // which they typed the days at most alone; and one they made to order since.
          await catalog.updateProductDetails([
            { id: saved.id, dispatch_days_min: null, dispatch_days_max: null },
            { id: (await rowOf(typed)).id, dispatch_days_min: 3, dispatch_days_max: 5 },
            { id: (await rowOf(half)).id, dispatch_days_min: null, dispatch_days_max: 4 },
            {
              id: (await rowOf(toOrder)).id,
              stock_nature: "made_to_order",
              cod_eligible: false,
              returnable: false,
              dispatch_days_min: null,
              dispatch_days_max: null,
            },
          ])

          const run = await quietSeed()

          expect(run.filled).toEqual([{ handle: ready.handle, filled: ["dispatch days"] }])
          expect(await rowOf(ready)).toEqual({ ...saved, updated_at: expect.any(Date) })
          expect(saved).toMatchObject({ dispatch_days_min: 1, dispatch_days_max: 2 })
          expect(await rowOf(typed)).toMatchObject({ dispatch_days_min: 3, dispatch_days_max: 5 })
          expect(await rowOf(half)).toMatchObject({ dispatch_days_min: null, dispatch_days_max: 4 })
          // A piece made to order never takes the days of one ready to ship: it waits for its own.
          expect(await rowOf(toOrder)).toMatchObject({
            dispatch_days_min: null,
            dispatch_days_max: null,
          })
          expect((await quietSeed()).filled).toEqual([])
        })

        it("fills a piece that has values of the store's own, and keeps them", async () => {
          const catalog = container.resolve<CatalogModuleService>(CATALOG_MODULE)
          const query = container.resolve(ContainerRegistrationKeys.QUERY)
          const ready = products.get("sky-blue-floral-diary") as ProductRow
          const ordered = products.get("red-black-bead-jewellery-set") as ProductRow
          const rowOf = async (piece: ProductRow) =>
            (await catalog.listProductDetails({ product_id: piece.id }))[0]!
          const keyOf = async (words: string, behaves_as: "small_batch" | "made_to_order") => {
            const { result } = await addListingValueWorkflow(container).run({
              input: { field: "stock_nature", words, behaves_as },
            })
            return result.key
          }
          const seasonal = await keyOf("Seasonal batch", "small_batch")
          const toOrder = await keyOf("Woven to order", "made_to_order")
          const dateless = { dispatch_days_min: null, dispatch_days_max: null }
          await catalog.updateProductDetails([
            { id: (await rowOf(ready)).id, stock_nature: seasonal, ...dateless },
            {
              id: (await rowOf(ordered)).id,
              stock_nature: toOrder,
              cod_eligible: false,
              returnable: false,
              ...dateless,
            },
          ])

          const run = await quietSeed()

          expect(run.filled).toEqual([{ handle: ready.handle, filled: ["dispatch days"] }])
          expect(await rowOf(ready)).toMatchObject({
            stock_nature: seasonal,
            dispatch_days_min: 1,
            dispatch_days_max: 2,
          })
          // It behaves as made to order, so a ready piece's days never go into it.
          expect(await rowOf(ordered)).toMatchObject({ stock_nature: toOrder, ...dateless })
          const [piece] = await loadPieces(query, [ready.id])
          expect(piece?.readiness.verdict).toBe("shown")
        })

        describe("with the golden fixtures built beside it", () => {
          // The SKU each fixture's readiness suggestion gives on this
          // database, one past the seeded pieces' highest number.
          const SUGGESTED: Readonly<Record<string, string>> = {
            "fixture-assorted-hand-fan": "PATT-FAN-002",
            "fixture-one-of-a-kind-jewellery-set": "DOKRA-JWL-005",
            "fixture-saree-with-exclusion": "KANTHA-SAR-019",
            "fixture-made-to-order-throw": "KANTHA-THR-001",
            "fixture-sold-out-figurine": "DOKRA-FIG-008",
          }
          let previewed: Snapshot
          let built: Map<string, BuiltFixture>
          let fixtures: Map<string, ProductRow>
          let judged: Map<string, Piece>

          const page = productPage

          beforeAll(async () => {
            await dbUtils.restore()
            previewed = await everything(container)
            built = new Map()
            for (const options of GOLDEN_FIXTURES) {
              built.set(options.handle, await buildGoldenFixture(container, options))
            }
            const rows = await readProducts(container)
            fixtures = new Map(GOLDEN_FIXTURES.map(({ handle }) => [handle, rows.get(handle)!]))
            const ids = [...built.values()].map((fixture) => fixture.product_id)
            const read = await loadPieces(container.resolve(ContainerRegistrationKeys.QUERY), ids)
            judged = new Map(read.map((piece) => [piece.row.handle, piece]))
            await dbUtils.snapshot()
          })

          it("adds five test-only products and reshapes no seeded one", async () => {
            expect([...built.keys()]).toEqual(Object.keys(SUGGESTED))
            expect(
              catalogue.products.filter((product) => product.handle.startsWith("fixture-"))
            ).toEqual([])
            const after = await everything(container)
            for (const [entity, rows] of Object.entries(previewed)) {
              expect([entity, after[entity]]).toEqual([entity, expect.arrayContaining(rows)])
            }
            expect(after.product).toHaveLength(previewed.product.length + 5)
          })

          it("takes the suggested SKU and reuses a seeded piece's photographs", () => {
            for (const options of GOLDEN_FIXTURES) {
              const row = fixtures.get(options.handle) as ProductRow
              const details = row.product_details as ProductDetails
              expect(row.variants.map((variant) => variant.sku)).toEqual([
                SUGGESTED[options.handle],
              ])
              expect(built.get(options.handle)?.sku).toBe(SUGGESTED[options.handle])
              const photos = [...(products.get(options.from) as ProductRow).images]
                .sort((a, b) => a.rank - b.rank)
                .map((image) => image.url)
              const ranked = [...row.images].sort((a, b) => a.rank - b.rank)
              expect(ranked.map((image) => image.url)).toEqual(photos)
              expect(details.image_notes.map((note) => note.image_id)).toEqual(
                ranked.map((image) => image.id)
              )
              for (const note of details.image_notes) {
                expect(note).toMatchObject({ is_actual_piece: false, source: "operator_photo" })
              }
            }
          })

          it("passes the gate and is served", async () => {
            for (const [handle, piece] of judged) {
              expect([handle, piece.readiness.blockers]).toEqual([handle, []])
              expect(piece.readiness.verdict).toBe("shown")
            }
            const handles = Object.keys(SUGGESTED)
            // A sold piece stays out of the listings and reachable at its own address.
            for (const handle of handles) {
              expect((await page(handle)).product.handle).toBe(handle)
            }
            const served = (await listing()).flatMap((result) => result.cards)
            expect(served.map((card) => card.handle)).toEqual(
              expect.arrayContaining(
                handles.filter((handle) => handle !== "fixture-sold-out-figurine")
              )
            )
            expect(served.map((card) => card.handle)).not.toContain("fixture-sold-out-figurine")
          })

          it("builds each golden shape", async () => {
            const fan = await page("fixture-assorted-hand-fan")
            expect(fan.facts).toMatchObject({
              is_assorted: true,
              assorted_note: "One fan, design chosen by us; the photo shows the range",
              stock_nature: "small_batch",
              craft_key: "pattachitra",
            })
            expect(fan.variants).toMatchObject([
              { price_paise: toPaise(599), availability: "in_stock", available_quantity: 3 },
            ])

            const jewellery = await page("fixture-one-of-a-kind-jewellery-set")
            expect(jewellery.facts).toMatchObject({
              stock_nature: "one_of_a_kind",
              whats_included: {
                items: [
                  { quantity: 1, item: "necklace" },
                  { quantity: 2, item: "earrings" },
                ],
                excludes: [],
              },
              materials: ["metal"],
              gst_rate_class: "flat_3",
              craft_key: "dokra",
            })
            expect(jewellery.variants).toMatchObject([
              { price_paise: toPaise(1499), availability: "in_stock", available_quantity: 1 },
            ])

            const saree = await page("fixture-saree-with-exclusion")
            expect(saree.facts).toMatchObject({
              whats_included: {
                items: [{ quantity: 1, item: "saree" }],
                excludes: ["blouse piece"],
              },
              making_method: "Hand embroidered",
              gst_rate_class: "flat_5",
              craft_key: "kantha",
            })
            expect(saree.facts.care_text).toEqual(expect.any(String))
            expect(saree.variants).toMatchObject([
              { price_paise: toPaise(7990), available_quantity: 1 },
            ])

            const throwPiece = await page("fixture-made-to-order-throw")
            expect(throwPiece.product.type.value).toBe("Throw")
            expect(throwPiece.facts).toMatchObject({
              stock_nature: "made_to_order",
              dispatch_days_min: 10,
              dispatch_days_max: 15,
              cod_eligible: false,
              returnable: false,
              craft_key: "kantha",
            })
            expect(throwPiece.variants).toMatchObject([
              { availability: "made_to_order", available_quantity: 3 },
            ])

            const figurine = await page("fixture-sold-out-figurine")
            expect(figurine.facts).toMatchObject({
              stock_nature: "one_of_a_kind",
              craft_key: "dokra",
            })
            expect(figurine.variants).toMatchObject([
              { availability: "sold_out", available_quantity: 0 },
            ])
          })
        })
      })
    })
  },
})
