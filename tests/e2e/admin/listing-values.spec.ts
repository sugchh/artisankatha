import { expect, test, type Locator, type Page } from "@playwright/test"

import { adminApi, signInToAdmin } from "../admin-api"
import { STOREFRONT } from "../stack/addresses"
import { choose, createDraftFan, openDetails, save, savedFact, widgetOf } from "./listing-details"

// The values of the store's own (ADR 0122), from Settings to a shopper's page at 390 px, Admin's
// width: the operator adds one for each fact in Listing values, gives them to a piece in Listing
// details, and reads them on the piece's page. Then one gets new words, one is retired, and one no
// piece has is deleted.

/** One fact's list on the Listing values page. */
const listOf = (page: Page, title: string) => page.getByRole("region", { name: title })

/** A value's row in its list, by its words. */
const rowOf = (list: Locator, words: string) =>
  list.getByRole("listitem").filter({ has: list.page().getByText(words, { exact: true }) })

/** Opens the form that adds a value, fills it, and waits for the store to take it. */
async function addValue(page: Page, one: string, fill: (form: Locator) => Promise<void>) {
  await page.getByRole("button", { name: `Add a ${one}` }).click()
  const form = page.getByRole("dialog", { name: `Add a ${one}` })
  await expect(form.getByRole("textbox", { name: "Words" })).toBeFocused()
  await fill(form)
  await form.getByRole("button", { name: "Add", exact: true }).click()
  await expect(form).toBeHidden()
  await expect(page.getByRole("button", { name: `Add a ${one}` })).toBeFocused()
}

async function act(page: Page, row: Locator, action: string) {
  await row.getByRole("button", { name: /^Actions for/ }).click()
  await page.getByRole("menuitem", { name: action }).click()
}

test("the operator adds values of the store's own, gives them to a piece, and a shopper reads them", async ({
  page,
  request,
}) => {
  // Eight steps over Admin and the store, where the other journeys have about five.
  test.slow()
  const api = await adminApi(request)
  const handle = `listing-values-${Date.now()}`
  const productId = await createDraftFan(api, handle, { stocked: 3 })
  const shop = `${STOREFRONT}/products/${handle}`
  const ownKeys = async () =>
    ((await api.get("/admin/listing-values")) as { values: { key: string }[] }).values.map(
      ({ key }) => key
    )
  const before = await ownKeys()
  try {
    await signInToAdmin(page)

    await test.step("finds Listing values in Settings", async () => {
      await page.goto("/app/settings")
      await expect(page.getByRole("heading", { name: "Store", level: 1 })).toBeVisible()
      // At Admin's phone width the settings' menu is behind the button at the top.
      await page.getByRole("button").first().click()
      await page.getByRole("link", { name: "Listing values" }).click()
      await expect(page.getByRole("heading", { name: "Listing values", level: 1 })).toBeVisible()
      await expect(listOf(page, "Stock natures")).toContainText(
        "Built in: One of a kind, Small batch, Made to order."
      )
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        390
      )
    })

    await test.step("is told under each field what a value needs before it is sent", async () => {
      await page.getByRole("button", { name: "Add a stock nature" }).click()
      const form = page.getByRole("dialog", { name: "Add a stock nature" })
      const words = form.getByRole("textbox", { name: "Words" })
      const add = form.getByRole("button", { name: "Add", exact: true })
      await add.click()
      await expect(words).toHaveAccessibleDescription("Type its words.")
      await expect(
        form.getByRole("radiogroup", { name: "Behaves as" })
      ).toHaveAccessibleDescription("Choose one.")
      await words.fill("Limited edition")
      await form.getByRole("radio", { name: "Small batch" }).click()
      await add.click()
      await expect(words).toBeFocused()
      await expect(words).toHaveAccessibleDescription(
        'These words say "Limited edition", which is never allowed in product copy. Use other words.'
      )
      // The form holds a change, so Admin asks before it throws the change away.
      await page.keyboard.press("Escape")
      await page
        .getByRole("alertdialog", { name: "Are you sure you want to leave this form?" })
        .getByRole("button", { name: "Continue" })
        .click()
      await expect(form).toBeHidden()
    })

    await test.step("adds a value for each fact", async () => {
      await addValue(page, "stock nature", async (form) => {
        await form.getByRole("textbox", { name: "Words" }).fill("Seasonal batch")
        await form.getByRole("radio", { name: "Small batch" }).click()
      })
      await addValue(page, "making method", async (form) => {
        await form.getByRole("textbox", { name: "Words" }).fill("Block printed")
        await form.getByRole("radio", { name: "Made by hand another way" }).click()
      })
      await addValue(page, "material", async (form) => {
        await form.getByRole("textbox", { name: "Words" }).fill("shola pith")
      })
      await addValue(page, "spec", async (form) => {
        await form.getByRole("textbox", { name: "Words" }).fill("Depth")
        await form.getByRole("checkbox", { name: "It is a size" }).check()
        await form.getByRole("button", { name: "Add", exact: true }).click()
        await expect(form.getByRole("textbox", { name: "Unit" })).toHaveAccessibleDescription(
          "A size needs its unit. Type it, such as cm."
        )
        await form.getByRole("textbox", { name: "Unit" }).fill("cm")
      })
      await expect(rowOf(listOf(page, "Stock natures"), "Seasonal batch")).toContainText(
        "Behaves as small batch. On no piece."
      )
      await expect(rowOf(listOf(page, "Specs"), "Depth")).toContainText("A size, in cm.")
    })

    const widget = widgetOf(page)
    await test.step("gives them to a piece, whose description says handmade", async () => {
      await page.goto(`/app/products/${productId}`)
      const drawer = await openDetails(page)
      await drawer.getByRole("radio", { name: "Pattachitra" }).check()
      await choose(page, drawer, "State", "West Bengal")
      await drawer.getByLabel("District", { exact: true }).fill("Paschim Medinipur")
      await drawer.getByRole("button", { name: "Add an item" }).click()
      await drawer.getByLabel("Item 1", { exact: true }).fill("hand fan")
      await choose(page, drawer, "Stock nature", "Seasonal batch")
      await choose(page, drawer, "Making method", "Block printed")
      await drawer.getByRole("checkbox", { name: "Paint", exact: true }).check()
      await drawer.getByRole("checkbox", { name: "Shola pith" }).check()
      await drawer.getByRole("button", { name: "Add a spec" }).click()
      await choose(page, drawer, "Spec 1", "Depth")
      await expect(drawer.getByLabel("Spec 1 unit", { exact: true })).toHaveValue("cm")
      await drawer.getByLabel("Spec 1 value", { exact: true }).fill("12")
      await choose(page, drawer, "GST rate class", "Flat 5")
      await drawer.getByLabel("Photo 1 alt text", { exact: true }).fill("The fan against a wall")
      await save(drawer)
      await expect(savedFact(widget, "Stock nature")).toHaveText("Seasonal batch")
      await expect(savedFact(widget, "Making method")).toHaveText("Block printed")
      await expect(savedFact(widget, "Materials")).toHaveText("Paint, Shola pith")
      await expect(savedFact(widget, "Specs")).toHaveText("Depth 12 cm")
      // The second save writes the SKU the first one's craft suggests.
      await save(await openDetails(page))
      await expect(widget.getByText("Ready to publish")).toBeVisible()
      await api.post(`/admin/products/${productId}`, { status: "published" })
    })

    const shopper = await page.context().newPage()
    await test.step("a shopper reads them on the piece's page", async () => {
      await expect
        .poll(async () => (await shopper.goto(shop))?.status(), { timeout: 30_000 })
        .toBe(200)
      await expect(shopper.locator("#stock-line:visible")).toHaveText(
        "3 left in this batchSeasonal batch."
      )
      const facts = shopper.getByRole("main")
      await expect(facts.getByText("Paint and shola pith", { exact: true })).toBeVisible()
      await expect(facts.getByText("Block printed", { exact: true })).toBeVisible()
      await expect(facts.getByText("12 cm", { exact: true })).toBeVisible()
    })

    await test.step("new words reach the piece's page at its next load", async () => {
      await page.goto("/app/settings/listing-values")
      const natures = listOf(page, "Stock natures")
      await act(page, rowOf(natures, "Seasonal batch"), "Change its words")
      const form = page.getByRole("dialog", { name: "Change the words of a stock nature" })
      await form.getByRole("textbox", { name: "Words" }).fill("Monsoon batch")
      await form.getByRole("button", { name: "Save" }).click()
      await expect(rowOf(natures, "Monsoon batch")).toContainText("On 1 piece.")
      await expect(page.getByRole("button", { name: "Actions for Monsoon batch" })).toBeFocused()
      await shopper.reload()
      await expect(shopper.locator("#stock-line:visible")).toContainText("Monsoon batch.")
    })

    await test.step("a value a piece has can't be deleted, and retiring it keeps it on the piece", async () => {
      const natures = listOf(page, "Stock natures")
      const row = rowOf(natures, "Monsoon batch")
      await row.getByRole("button", { name: "Actions for Monsoon batch" }).click()
      await expect(page.getByRole("menuitem", { name: /Delete.*on 1 piece/ })).toBeDisabled()
      await page.getByRole("menuitem", { name: "Retire" }).click()
      await expect(row).toContainText("Retired")

      await page.goto(`/app/products/${productId}`)
      await expect(savedFact(widget, "Stock nature")).toHaveText("Monsoon batch (retired)")
      await expect(widget.getByText("Live on the store")).toBeVisible()
      await shopper.reload()
      await expect(shopper.locator("#stock-line:visible")).toContainText("Monsoon batch.")
    })

    await test.step("a value no piece has is deleted, after a question", async () => {
      await page.goto("/app/settings/listing-values")
      await addValue(page, "material", async (form) => {
        await form.getByRole("textbox", { name: "Words" }).fill("lac")
      })
      const row = rowOf(listOf(page, "Materials"), "Lac")
      await act(page, row, "Delete")
      await page
        .getByRole("alertdialog", { name: "Delete Lac?" })
        .getByRole("button", { name: "Delete" })
        .click()
      await expect(row).toBeHidden()
    })
  } finally {
    // The piece first: a value it has can't be deleted.
    await api.delete(`/admin/products/${productId}`)
    for (const key of await ownKeys()) {
      if (!before.includes(key)) await api.delete(`/admin/listing-values/${key}`)
    }
  }
})
