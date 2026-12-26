import { expect, test, type Page } from "@playwright/test"

import { adminApi, signInToAdmin, stockOf } from "../admin-api"
import { expectPageHeading } from "../browse/checks"
import { shopperOf } from "../checkout/shopper"
import { registerCiShopper } from "../ci-shopper"
import { BACKEND, EDGE_IP_HEADER, freshAddress } from "../stack/addresses"

// The operator closes a shopper's account by Admin's own Delete, with its own question, while the shopper's
// browser is still signed in (ADR 0217): the browser reads as signed out from its next page on, whatever
// page or press comes next. The case buys a piece that no other case reads.

const PIECE = "kathakali-face-wall-art"

test.use({ extraHTTPHeaders: { [EDGE_IP_HEADER]: freshAddress() } })

/** Presses Delete on the customer's page in Admin, and answers its question by typing the email. */
async function deleteInAdmin(page: Page, email: string) {
  await page.getByRole("heading", { name: email }).waitFor()
  await page.getByRole("main").getByRole("button").first().click()
  await page.getByRole("menuitem", { name: "Delete" }).click()
  const question = page.getByRole("alertdialog")
  await expect(question).toContainText("This action cannot be undone.")
  await question.getByRole("textbox").fill(email)
  await question.getByRole("button", { name: "Delete" }).click()
}

test("a browser that was signed in reads as signed out once the operator closed the account", async ({
  browser,
  page,
}) => {
  // Admin's page opens twice, and the browser asks for eight pages one after the other.
  test.setTimeout(180_000)
  const admin = await browser.newContext({
    baseURL: BACKEND,
    viewport: { width: 1280, height: 800 },
  })
  const api = await adminApi(admin.request)
  await (await stockOf(api, PIECE)).set(10)
  const shopper = await shopperOf(page.request, PIECE)
  const { email } = shopper.credentials
  await shopper.cashOrder()
  const { id: bag } = await shopper.bag(1)
  await shopper.open(page, bag)
  const signedIn = await page.context().cookies()
  const main = page.getByRole("main")

  await page.goto("/account")
  await main
    .getByRole("link", { name: /AK-\d+/ })
    .first()
    .click()
  await expectPageHeading(page, /^Order AK-\d+$/)
  const orderPage = new URL(page.url()).pathname

  const { customers } = (await api.get(`/admin/customers?q=${encodeURIComponent(email)}`)) as {
    customers: { id: string }[]
  }
  const customerPage = `/app/customers/${customers[0]!.id}`
  const operator = await admin.newPage()
  await signInToAdmin(operator)

  // A payment that is open keeps the account, and Admin says so in words.
  const paying = await shopper.bag(1)
  await shopper.openPayment(paying)
  await operator.goto(customerPage)
  await deleteInAdmin(operator, email)
  await expect(
    operator.getByText(/^Nothing was deleted\. A payment of this shopper's/)
  ).toBeVisible()
  await page.reload()
  await expectPageHeading(page, /^Order AK-\d+$/)

  await shopper.endPayment(paying.id)
  await operator.goto(customerPage)
  await deleteInAdmin(operator, email)
  await expect(operator).toHaveURL(/\/app\/customers$/)

  // The piece's page needs nobody. Its header offers the sign-in, and no bag.
  await page.goto(`/products/${PIECE}`)
  const header = page.getByRole("banner")
  await expect(header.getByRole("link", { name: "Sign in" })).toBeVisible()
  await expect(header.getByRole("link", { name: "Bag", exact: true })).toBeVisible()
  await main.getByRole("button", { name: "Add to bag", exact: true }).click()
  await expect(page).toHaveURL(`/login?session=ended&next=%2Fproducts%2F${PIECE}`)
  const names = (await page.context().cookies()).map(({ name }) => name)
  expect(names).not.toContain("ak_jwt")

  // Each of these alone, as the first thing that the browser asks for.
  for (const path of [orderPage, "/account", "/account/addresses", "/bag", "/checkout"]) {
    await page.context().addCookies(signedIn)
    await page.goto(path)
    await expect(page, path).toHaveURL(/\/login\?session=ended/)
    await expectPageHeading(page, /^Sign in/)
    await expect(main).toContainText("You've been signed out.")
  }

  // Without the session the store is open as to any visitor, and the email is free again.
  await page.goto(`/products/${PIECE}`)
  await main.getByRole("button", { name: "Add to bag", exact: true }).click()
  await expect(page.getByRole("dialog", { name: "Added to your bag" })).toBeVisible()
  await registerCiShopper(page.request, email)
  await admin.close()
})
