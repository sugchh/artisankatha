import type { About } from "@artisankatha/shared"
import { model } from "@medusajs/framework/utils"

// A saved version (ADR 0175): one save of a page the operator edits in Admin, kept whole. A page's
// newest row is the live one, but for a row whose shape the page's schema no longer reads (../about.ts).
// `page` is the page's name, `about` for the only one so far. `content` is a value that the page's
// shared schema took, AboutV1 for About.
const SavedVersion = model
  .define(
    { name: "SavedVersion", tableName: "saved_version" },
    {
      id: model.id({ prefix: "sver" }).primaryKey(),
      page: model.text(),
      content: model.json<About>(),
      saved_at: model.dateTime(),
    }
  )
  .indexes([{ on: ["page", "saved_at"] }])

export default SavedVersion
