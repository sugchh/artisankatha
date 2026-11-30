import { readFile, writeFile } from "node:fs/promises"
import path from "node:path"

import type { ExecArgs, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules, ProductStatus } from "@medusajs/framework/utils"
import { createProductsWorkflow, uploadFilesWorkflow } from "@medusajs/medusa/core-flows"

import { setupStore } from "./setup-store"

// Six pieces of the old store's catalogue, with the owner's own photograph of each
// (apps/backend/seed/photos, as in the old repo). The browser tests browse and buy them, and the
// home's "Just in at the stall" shows all six in two rows of three from 640 to 1023 px.
const PIECES = [
  {
    handle: "bird-motif-lidded-basket",
    title: "Bird Motif Lidded Basket",
    description:
      "A rounded cream-toned woven basket with a lift-off lid and arched loop handle. Brown bird silhouettes and pink, blue and green accents interrupt the pale horizontal coils.",
    price: 1250,
    photo: "bird-motif-lidded-basket-1-d4228bfeb397.webp",
  },
  {
    handle: "sky-blue-floral-diary",
    title: "Sky Blue Floral Diary",
    description:
      "A vivid sky-blue diary cover with rust, cream and gold-toned floral motifs over rows of pale running stitches. A small tab fastener closes the cover.",
    price: 750,
    photo: "sky-blue-floral-diary-1-de41df75f1b5.webp",
  },
  {
    handle: "dokra-openwork-turtle",
    title: "Dokra Openwork Turtle",
    description:
      "A gold-toned turtle figure with an upturned head, four low feet and an airy openwork shell of curled scrolls and ribbed bands.",
    price: 2200,
    photo: "dokra-openwork-turtle-1-74b90d91eb0a.webp",
  },
  {
    handle: "black-white-fish-pattern-teapot",
    title: "Black & White Fish Pattern Teapot",
    description:
      "A rounded white teapot form covered in bold black fish, patterned scales and floral details, with a loop handle, short spout and removable flower-painted lid. For decorative display only.",
    price: 1600,
    photo: "black-white-fish-pattern-teapot-1-faa0e2f0580e.webp",
  },
  {
    handle: "scarlet-spiral-spectacle-case",
    title: "Scarlet Spiral Spectacle Case",
    description:
      "A scarlet spectacle case with bold black and pale spiral stitching. A dark press stud closes the rounded flap, and the interior is a matching red.",
    price: 550,
    photo: "scarlet-spiral-spectacle-case-1-08d7a5504085.webp",
  },
  {
    handle: "owl-pendant-jewellery-set",
    title: "Owl Pendant Jewellery Set",
    description:
      "A gold-toned necklace with a small owl-shaped openwork pendant and matching owl drop earrings. Dark red bead accents sit above the owl forms.",
    price: 1550,
    photo: "owl-pendant-jewellery-set-1-f3233f859124.webp",
  },
]
const PHOTOS = path.join(process.cwd(), "seed", "photos")

/** Saves a photograph with Medusa's file provider, which serves it under /static/. */
async function upload(container: MedusaContainer, file: string): Promise<string> {
  const content = (await readFile(path.join(PHOTOS, file))).toString("base64")
  const { result } = await uploadFilesWorkflow(container).run({
    input: { files: [{ filename: file, mimeType: "image/webp", content, access: "public" }] },
  })
  return result[0].url
}

/** Adds each piece that the store doesn't have yet. A second run adds nothing. */
async function addPieces(container: MedusaContainer): Promise<void> {
  const handles = PIECES.map(({ handle }) => handle)
  const have = await container.resolve(Modules.PRODUCT).listProducts({ handle: handles })
  const missing = PIECES.filter(({ handle }) => !have.some((piece) => piece.handle === handle))
  if (missing.length === 0) return

  const [channel] = await container.resolve(Modules.SALES_CHANNEL).listSalesChannels({})
  const fulfillment = container.resolve(Modules.FULFILLMENT)
  const [profile] = await fulfillment.listShippingProfiles({ type: "default" })
  const products = []
  for (const piece of missing) {
    const photo = await upload(container, piece.photo)
    products.push({
      handle: piece.handle,
      title: piece.title,
      description: piece.description,
      status: ProductStatus.PUBLISHED,
      thumbnail: photo,
      images: [{ url: photo }],
      shipping_profile_id: profile.id,
      options: [{ title: "Default", values: ["Default"] }],
      variants: [
        {
          title: "Default",
          options: { Default: "Default" },
          // The tests buy a piece on every run, so its stock never runs out.
          manage_inventory: false,
          prices: [{ currency_code: "inr", amount: piece.price }],
        },
      ],
      sales_channels: [{ id: channel.id }],
    })
  }
  await createProductsWorkflow(container).run({ input: { products } })
}

/**
 * Sets the store up as setup-store.ts does, and adds six demo pieces with a photograph each.
 * Run: npx medusa exec ./src/scripts/seed-demo.ts [a file for the publishable key]
 */
export default async function seedDemo({ container, args }: ExecArgs): Promise<void> {
  const { publishableKey } = await setupStore(container)
  await addPieces(container)
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  if (args?.[0]) {
    await writeFile(args[0], publishableKey)
    logger.info(`The storefront's publishable key is in ${args[0]}`)
  } else logger.info(`The storefront's publishable key: ${publishableKey}`)
}
