import path from "node:path"

import { CACHE_TAGS } from "@artisankatha/shared"
import type { ExecArgs, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, ProductStatus } from "@medusajs/framework/utils"
import { updateProductsWorkflow } from "@medusajs/medusa/core-flows"

import { refuseArguments, refuseOutsideDevelopment } from "../lib/refusals"
import { loadPieces, refreshCatalogue } from "../modules/catalog/load"
import type { Piece } from "../modules/catalog/shape"
import { readSeedCatalogue, seedFolder } from "../seed/catalogue"
import { printReport } from "../seed/report"

// The seed's preview: publishes the drafts the seed made, so development, the browser tests and a
// rehearsal browse the old store's catalogue with the owner's photographs. It sets each seeded
// piece's status to published through Medusa's own product update workflow, the path Admin's
// Publish button takes, and changes nothing else: no fact, no price, no stock, no photograph. The
// publish gate then decides what the storefront shows (ADR 0114): a piece with a blocker stays
// "Published but hidden from the store", and the report names its blockers. Only a piece whose
// handle is in catalogue.json is touched: one the developer made by hand is left alone. Like the
// seed it takes no arguments and never runs in production: the env module refuses it before it
// checks the settings (config/env.ts), and the script checks again as it starts. Run it after setup-store and the seed:
//
//   npx medusa exec ./src/scripts/seed-preview.ts

export type PreviewOptions = Readonly<{
  /** The folder that holds catalogue.json. */
  folder: string
}>

/** What one preview run did, by handle in catalogue.json's order. */
export type PreviewRun = Readonly<{
  published: readonly string[]
  already: readonly string[]
}>

/**
 * Publishes the seeded drafts, so the storefront shows the seed.
 * Run: npx medusa exec ./src/scripts/seed-preview.ts
 */
export default async function seedPreview({ container, args }: ExecArgs): Promise<void> {
  refuseOutsideDevelopment("seed-preview")
  refuseArguments("The seed preview", "it publishes the seeded drafts and nothing else", args)
  await runSeedPreview(container, { folder: seedFolder() })
}

/** Runs the whole preview with a folder, so a test can drive it as the script does. */
export async function runSeedPreview(
  container: MedusaContainer,
  options: PreviewOptions
): Promise<PreviewRun> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const catalogue = await readSeedCatalogue(path.join(options.folder, "catalogue.json"))
  const handles = catalogue.products.map((product) => product.handle)
  const { data } = await query.graph({
    entity: "product",
    fields: ["id", "handle", "status"],
    filters: { handle: handles },
  })
  const rows = data as { id: string; handle: string; status: string }[]
  const inOrder = (subset: typeof rows) =>
    handles.filter((handle) => subset.some((row) => row.handle === handle))
  const drafts = rows.filter((row) => row.status !== ProductStatus.PUBLISHED)
  if (drafts.length > 0) {
    await updateProductsWorkflow(container).run({
      input: {
        selector: { id: drafts.map((row) => row.id) },
        update: { status: ProductStatus.PUBLISHED },
      },
    })
  }
  const run: PreviewRun = {
    published: inOrder(drafts),
    already: inOrder(rows.filter((row) => row.status === ProductStatus.PUBLISHED)),
  }
  // Each publish tells the storefront, but the shop's copy may still hold the store before the
  // run: one forget at the end, so the storefront drops its copy too.
  await refreshCatalogue(container, [CACHE_TAGS.catalog])

  const pieces = await loadPieces(
    query,
    rows.map((row) => row.id)
  )
  await printReport(report(run, pieces))
  return run
}

/** What the preview prints: what it published, what the store shows, and each hidden piece's blockers. */
function report(run: PreviewRun, pieces: readonly Piece[]): string {
  const hidden = pieces.filter((piece) => piece.readiness.verdict !== "shown")
  return [
    "Seed preview (development and test only)",
    `  Published in this run: ${run.published.length}; already published: ${run.already.length}`,
    `  Shown on the store: ${pieces.length - hidden.length} of ${pieces.length}`,
    `  Published but hidden from the store: ${hidden.length}`,
    ...hidden
      .map((piece) => {
        const sku = piece.row.variants[0]?.sku ?? "no SKU"
        const blockers = piece.readiness.blockers.map((blocker) => blocker.message).join("; ")
        return `    ${sku}  ${piece.row.handle}: ${blockers}`
      })
      .sort(),
  ].join("\n")
}
