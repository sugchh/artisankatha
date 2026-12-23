import { execFile } from "node:child_process"
import { readFileSync } from "node:fs"
import path from "node:path"
import { promisify } from "node:util"

import { expect, test, type Page } from "@playwright/test"

import { OPERATOR, signInToAdmin } from "../admin-api"
import { RELEASE_WORDS } from "../stack/about"

// Admin as the backend's image serves it (ADR 0162): `medusa build` makes it there and nowhere else
// in the check. The About editor draws the store's page in copies of the storefront's two fonts (ADR
// 0175), whose folder the image never sees.

test.use({ baseURL: "http://admin.localhost:8080" })

const BACKEND_CONTAINER = "artisankatha-images-backend-1"
const STORES_FONTS = path.join(__dirname, "../../../apps/storefront/src/app/fonts")

/** The fonts Chromium drew an element's words in, by the names inside the fonts' own files. */
async function drawnIn(page: Page, words: string) {
  const browser = await page.context().newCDPSession(page)
  await browser.send("DOM.enable")
  await browser.send("CSS.enable")
  const { searchId } = await browser.send("DOM.performSearch", { query: `//*[text()="${words}"]` })
  const { nodeIds } = await browser.send("DOM.getSearchResults", {
    searchId,
    fromIndex: 0,
    toIndex: 1,
  })
  const { fonts } = await browser.send("CSS.getPlatformFontsForNode", { nodeId: nodeIds[0]! })
  return fonts.map(({ familyName, isCustomFont }) => ({ familyName, isCustomFont }))
}

test("the image's Admin draws the About editor in the store's two fonts, which it serves itself", async ({
  page,
}) => {
  // The demo store has no operator, so Medusa's own command makes one in the backend's container.
  await promisify(execFile)("docker", [
    ...["exec", BACKEND_CONTAINER, "npx", "--no-install", "medusa", "user"],
    ...["--email", OPERATOR.email, "--password", OPERATOR.password],
  ])
  await signInToAdmin(page)
  const served = new Map<string, Buffer>()
  page.on("response", async (response) => {
    const file = new URL(response.url()).pathname.split("/").pop()!
    if (file.endsWith(".woff2") && response.ok()) served.set(file, await response.body())
  })

  await page.goto("/app/settings/about")
  await expect(page.getByRole("heading", { name: RELEASE_WORDS.title })).toBeVisible()
  await page.evaluate(() => document.fonts.ready)

  expect(await drawnIn(page, RELEASE_WORDS.greeting)).toEqual([
    { familyName: "Kalam", isCustomFont: true },
  ])
  expect(await drawnIn(page, RELEASE_WORDS.title)).toEqual([
    { familyName: "Bricolage Grotesque", isCustomFont: true },
  ])
  for (const name of ["kalam-700-latin-inr", "bricolage-grotesque-400-700-latin-inr"]) {
    const file = [...served.keys()].find((file) => file.startsWith(name))
    expect(file, `${name} is served`).toBeDefined()
    expect(served.get(file!)!.equals(readFileSync(path.join(STORES_FONTS, `${name}.woff2`)))).toBe(
      true
    )
  }
})
