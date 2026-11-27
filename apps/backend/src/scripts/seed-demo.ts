import { readFile, writeFile } from "node:fs/promises"
import path from "node:path"

import type { ExecArgs, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules, ProductStatus } from "@medusajs/framework/utils"
import { createProductsWorkflow, uploadFilesWorkflow } from "@medusajs/medusa/core-flows"

import { setupStore } from "./setup-store"

// Two pieces of the old store's catalogue, with the owner's own photograph of each
// (apps/backend/seed/photos, as in the old repo). The browser tests browse and buy them.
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
 * Sets the store up as setup-store.ts does, and adds two demo pieces with a photograph each.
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
