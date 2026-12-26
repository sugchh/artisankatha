import { readFile } from "node:fs/promises"

import { expect, test } from "@playwright/test"

import { adminApi, saveExport, signInToAdmin, stockOf } from "../admin-api"
import { placeCodOrder } from "../store-api"

// An export as the operator makes one (ADR 0214): Export on Admin's list, then the file from Admin's
// own notice, saved by the browser. Whoever isn't signed in to Admin gets nothing at the notice's
// address. The case places an order of its own, and puts its piece's stock back.

const HANDLE = "green-white-spectacle-case"

test("the operator saves the orders and the pieces from Admin's notices, and nobody else can", async ({
  page,
  request,
}) => {
  const api = await adminApi(request)
  const stock = await stockOf(api, HANDLE)
  try {
    const order = await placeCodOrder(api, request, HANDLE)
    await signInToAdmin(page)

    for (const [list, name, words] of [
      ["orders", /^\d+-order-exports\.csv$/, order.id],
      ["products", /^\d+-product-exports\.csv$/, HANDLE],
    ] as const) {
      await test.step(`the ${list}`, async () => {
        const { file, address } = await saveExport(page, list)

        expect(file.suggestedFilename()).toMatch(name)
        expect(await readFile(await file.path(), "utf8")).toContain(words)
        expect((await request.get(address)).status()).toBe(401)
      })
    }
  } finally {
    await stock.set(stock.stocked)
  }
})
