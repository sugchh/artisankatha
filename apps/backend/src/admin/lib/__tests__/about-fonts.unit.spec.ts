import { readFileSync, readdirSync } from "node:fs"
import path from "node:path"

// The About editor draws the store's page in the store's two typefaces (ADR 0175). The backend's
// image never sees the storefront's folder, so Admin holds copies, and a font that changes in the
// storefront changes here too. turbo.json names that folder among this test's files.

const STORE = path.join(__dirname, "../../../../../storefront/src/app/fonts")
const COPIES = path.join(__dirname, "../../components/about/fonts")

describe("the About editor's fonts", () => {
  it("are the storefront's files, each with its licence", () => {
    const files = readdirSync(STORE).sort()
    expect(files.filter((file) => file.endsWith(".woff2"))).toHaveLength(2)
    expect(readdirSync(COPIES).sort()).toEqual(files)
    for (const file of files) {
      const same = readFileSync(path.join(COPIES, file)).equals(
        readFileSync(path.join(STORE, file))
      )
      expect({ file, same }).toEqual({ file, same: true })
    }
  })
})
