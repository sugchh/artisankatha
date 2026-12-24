import { MedusaService } from "@medusajs/framework/utils"

import SavedVersion from "./models/saved-version"

// The generated reads and writes of `saved_version`, and nothing else (ADR 0175). A save goes
// through a workflow (src/workflows/pages), and a read through ./about.ts.
export default class PagesModuleService extends MedusaService({ SavedVersion }) {}

/** A saved_version row as the generated service answers it. */
export type SavedVersionRow = Awaited<ReturnType<PagesModuleService["listSavedVersions"]>>[number]
