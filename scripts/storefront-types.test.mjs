import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

// The SDK's type files import @medusajs/types, and the SDK doesn't install that package.
// So the storefront names it, at the SDK's own version (ADR 0016).
const read = (file) => JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url), "utf8"))
const storefront = read("apps/storefront/package.json")

test("the storefront names the package that holds Medusa's types", () => {
  const sdk = storefront.dependencies["@medusajs/js-sdk"]
  assert.equal(storefront.devDependencies["@medusajs/types"], sdk)
})
