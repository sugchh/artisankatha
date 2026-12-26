import { readFileSync } from "node:fs"

import {
  expect,
  test,
  type APIRequestContext,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test"

import {
  expectAccessible,
  expectFormButton,
  expectNoOverflow,
  expectPageHeading,
} from "../browse/checks"
import { installCheckoutFakes, openedCheckouts } from "../checkout/fakes"
import { registerCiShopper } from "../ci-shopper"
import { BACKEND, EDGE_IP_HEADER, KEY_FILE, freshAddress } from "../stack/addresses"
import { googleCode, playGoogle } from "./google"

// The Addresses page and the signed-in checkout (04 TMA.4, E.4.7, E.4.9;
// ADR-226, ADR-231). A new shopper signed in with Google adds an address,
// the PIN filling the state and the city, and it becomes the account's
// default; adds a second, whose save pressed offline keeps the form and
// every field with the connection notice focused (ADR-330), makes it the
// default, edits the first, which opens with its saved PIN answered so the
// city and the state follow its new PIN (ADR-339), and deletes it with the
// Delete that names it. At checkout the account's name and
// email stand as text with no email field, the saved addresses come first
// with the default chosen and its dates answered, and Pay copies its fields
// into the cart; a new address typed at checkout joins the account while its
// "Save to my addresses" box is ticked, and not when it is unticked. Axe at
// 1280 and 360 px on the Addresses page, its form and the checkout, nothing
// overflowing. Pay opens a fake Checkout that closes unpaid, and the hold it
// leaves is on a piece no other journey buys.
//
// The old file on this stack (ADR 0136). Its Store API calls go to the backend here, with the
// stack's publishable key and the shopper's session. The bag is filled with Add to bag, since a
// cart with an owner answers its owner's token alone (ADR 0098). Pay holds no stock until slice 58,
// so nothing is put back after it. The window that closes unpaid says so in this store's words.

const PIECE = "/products/emerald-circle-pattern-diary"

// Each run's browser at an address of its own, as the edge would name it, so the limits that count
// by address count no run against another (ADR 0091).
test.use({ extraHTTPHeaders: { [EDGE_IP_HEADER]: freshAddress() } })

/** Signs a new Google account in and lands on its orders page; answers the session's bearer header. */
async function signIn(page: Page, context: BrowserContext): Promise<Record<string, string>> {
  await playGoogle(context, googleCode())
  await page.goto("/login")
  await page.getByRole("main").getByRole("link", { name: "Continue with Google" }).click()
  await expect(page).toHaveURL("/account")
  const session = (await context.cookies()).find((cookie) => cookie.name === "ak_jwt")!
  return { authorization: `Bearer ${session.value}` }
}

/** A Store API call to the backend as the shopper, with the stack's publishable key. */
async function store(
  request: APIRequestContext,
  path: string,
  session: Record<string, string>,
  data?: Record<string, unknown>
): Promise<unknown> {
  const headers = { ...session, "x-publishable-api-key": readFileSync(KEY_FILE, "utf8").trim() }
  const response = data
    ? await request.post(`${BACKEND}${path}`, { headers, data })
    : await request.get(`${BACKEND}${path}`, { headers })
  expect(response.ok(), `${path}: ${await response.text()}`).toBe(true)
  return response.json()
}

/** The account's saved addresses as the backend holds them: each one's first line, the default's marked. */
async function savedLines(
  request: APIRequestContext,
  session: Record<string, string>
): Promise<string[]> {
  const { customer } = (await store(
    request,
    "/store/customers/me?fields=addresses.address_1,addresses.is_default_shipping",
    session
  )) as { customer: { addresses: { address_1: string; is_default_shipping: boolean }[] } }
  return customer.addresses
    .map((address) => `${address.address_1}${address.is_default_shipping ? " (default)" : ""}`)
    .sort()
}

/** A field by its label among the visible ones: Next keeps a page left earlier mounted, hidden. */
const visibleField = (scope: Locator, label: string) =>
  scope.getByLabel(label).filter({ visible: true })

/** Fills an address's fields, PIN first so the city and the state are filled in, then the rest. */
async function fillAddress(scope: Locator, house: string, pin = "700029") {
  await visibleField(scope, "PIN code").fill(pin)
  await expect(visibleField(scope, "State")).toHaveValue("in-wb")
  await expect(visibleField(scope, "City or district")).toHaveValue("Kolkata")
  await visibleField(scope, "First name").fill("Priya")
  await visibleField(scope, "Last name").fill("Sen")
  await visibleField(scope, "House, flat or building").fill(house)
  await visibleField(scope, "Street, area or locality").fill("12 Lake Road, Ballygunge")
}

async function expectAccessibleAtBothWidths(page: Page) {
  await expectAccessible(page)
  await page.setViewportSize({ width: 360, height: 740 })
  await expectAccessible(page)
  await expectNoOverflow(page)
  await page.setViewportSize({ width: 1280, height: 800 })
}

const card = (page: Page, house: string) =>
  page.getByRole("main").getByRole("listitem").filter({ hasText: house })

test("the Addresses page adds, edits, makes default and deletes addresses, the first its default", async ({
  page,
  context,
}) => {
  const session = await signIn(page, context)
  const request = context.request
  const main = page.getByRole("main")
  await page.goto("/account/addresses")
  await expectPageHeading(page, "Addresses")
  await expect(main.getByRole("heading", { name: "No addresses yet" })).toBeVisible()
  await expectAccessibleAtBothWidths(page)

  await main.getByRole("link", { name: "Add an address" }).first().click()
  await expect(page).toHaveURL("/account/addresses/new")
  await expectPageHeading(page, "Add an address")
  await expect(main.getByText("Your first address becomes your default")).toBeVisible()
  await fillAddress(main, "Flat 4B, Rosewood Apartments")
  await visibleField(main, "Mobile number").fill("98300 12345")
  await expectAccessibleAtBothWidths(page)
  const save = main.getByRole("button", { name: "Save address" }).filter({ visible: true })
  await expectFormButton(page, save)
  await save.click()
  await expect(page).toHaveURL("/account/addresses")
  await expect(card(page, "Flat 4B")).toContainText("Default")
  await expect(card(page, "Flat 4B")).toContainText("+91 98300 12345")

  // A refused save names what to fix and keeps what was typed.
  await main.getByRole("link", { name: "Add an address" }).click()
  await visibleField(main, "House, flat or building").fill("House 22, Station Road")
  await main.getByRole("button", { name: "Save address" }).filter({ visible: true }).click()
  const summary = main.locator('[aria-labelledby$="-problems"]')
  await expect(summary).toBeFocused()
  await expect(summary).toContainText(/^Fix \d+ things to continue/)
  await expect(visibleField(main, "House, flat or building")).toHaveValue("House 22, Station Road")
  await fillAddress(main, "House 22, Station Road")
  await visibleField(main, "Mobile number").fill("9434055678")
  await expect(visibleField(main, "Make this my default address")).not.toBeChecked()

  // A save that gets no answer keeps the form and every field, with the
  // connection notice over Save address, focused (ADR-330).
  await context.setOffline(true)
  try {
    await main.getByRole("button", { name: "Save address" }).filter({ visible: true }).click()
    const notice = main
      .locator('[data-slot="notice"]')
      .filter({ hasText: "We didn't hear back from the stall" })
    await expect(notice).toContainText("Check your connection, then try again.")
    await expect(notice).toBeFocused()
    await expect(page).toHaveURL("/account/addresses/new")
    await expect(page.getByText("Something went wrong")).toHaveCount(0)
    await expect(visibleField(main, "PIN code")).toHaveValue("700029")
    await expect(visibleField(main, "City or district")).toHaveValue("Kolkata")
    await expect(visibleField(main, "State")).toHaveValue("in-wb")
    await expect(visibleField(main, "First name")).toHaveValue("Priya")
    await expect(visibleField(main, "House, flat or building")).toHaveValue(
      "House 22, Station Road"
    )
    await expect(visibleField(main, "Mobile number")).toHaveValue("9434055678")
  } finally {
    await context.setOffline(false)
  }

  // Back online, the same press saves it.
  await main.getByRole("button", { name: "Save address" }).filter({ visible: true }).click()
  await expect(page).toHaveURL("/account/addresses")
  await expect(card(page, "House 22")).not.toContainText("Default")
  expect(await savedLines(request, session)).toEqual([
    "Flat 4B, Rosewood Apartments (default)",
    "House 22, Station Road",
  ])
  await expectAccessibleAtBothWidths(page)

  await card(page, "House 22")
    .getByRole("button", { name: /^Make default/ })
    .click()
  await expect(card(page, "House 22")).toContainText("Default")
  // The default heads the cards.
  await expect(main.getByRole("listitem").filter({ hasText: "Kolkata" }).first()).toContainText(
    "House 22"
  )
  expect(await savedLines(request, session)).toEqual([
    "Flat 4B, Rosewood Apartments",
    "House 22, Station Road (default)",
  ])

  // A ringed link reads as the button it is drawn as, with no link underline (05 §7.1).
  const edit = card(page, "Flat 4B").getByRole("link", { name: /^Edit/ })
  await expect(edit).toHaveCSS("text-decoration-line", "none")
  await edit.click()
  await expectPageHeading(page, "Edit the address")
  await expect(visibleField(main, "House, flat or building")).toHaveValue(
    "Flat 4B, Rosewood Apartments"
  )
  // Edit opens with its saved PIN answered on the server, so the saved city
  // and state, which match that answer, follow a new PIN (ADR-339).
  await expect(visibleField(main, "PIN code")).toHaveAccessibleDescription(/We deliver to 700029\./)
  await visibleField(main, "PIN code").fill("781001")
  await expect(visibleField(main, "City or district")).toHaveValue("Guwahati")
  await expect(visibleField(main, "State")).toHaveValue("in-as")
  await visibleField(main, "House, flat or building").fill("Flat 5C, Rosewood Apartments")
  await main.getByRole("button", { name: "Save address" }).filter({ visible: true }).click()
  await expect(page).toHaveURL("/account/addresses")
  await expect(card(page, "Flat 5C")).toContainText("Guwahati, Assam 781001")

  // Delete asks first.
  await main.getByLabel("Delete the address at Flat 5C, Rosewood Apartments, Guwahati").click()
  await expect(card(page, "Flat 5C")).toContainText("Delete this address?")
  await card(page, "Flat 5C")
    .getByRole("button", { name: /^Yes, delete the address at/ })
    .click()
  await expect(card(page, "Flat 5C")).toHaveCount(0)
  expect(await savedLines(request, session)).toEqual(["House 22, Station Road (default)"])
})

test("an address's form holds what was typed at Back, its default box too, and shows none of it to the shopper who signs in next", async ({
  page,
  context,
}) => {
  const session = await signIn(page, context)
  await store(context.request, "/store/customers/me/addresses", session, {
    ...{ first_name: "Priya", last_name: "Sen", phone: "+919830012345" },
    ...{ address_1: "Flat 4B, Rosewood Apartments", address_2: "12 Lake Road, Ballygunge" },
    ...{ city: "Kolkata", province: "in-wb", postal_code: "700029", country_code: "in" },
    metadata: { v: 1, landmark: null },
  })
  const main = page.getByRole("main")
  const nav = page.getByRole("navigation", { name: "Your account" }).filter({ visible: true })
  const add = async () => {
    await nav.getByRole("link", { name: "Addresses" }).click()
    await expectPageHeading(page, "Addresses")
    await main
      .getByRole("link", { name: "Add an address" })
      .filter({ visible: true })
      .first()
      .click()
    await expectPageHeading(page, "Add an address")
  }
  const labels = ["Mobile number", "First name", "Last name", "PIN code", "City or district"]
  labels.push("State", "House, flat or building", "Street, area or locality", "Landmark")
  const held = () => Promise.all(labels.map((label) => visibleField(main, label).inputValue()))
  const box = visibleField(main, "Make this my default address")

  await page.setViewportSize({ width: 360, height: 740 })
  await page.goto("/account")
  await add()
  await fillAddress(main, "House 22, Station Road")
  await visibleField(main, "Mobile number").fill("12345")
  await box.check()
  const typed = await held()
  await main.getByRole("button", { name: "Save address" }).filter({ visible: true }).click()
  const refused = main.getByText(/^Fix 1 thing to continue$/)
  await expect(refused).toBeVisible()

  await nav.getByRole("link", { name: "Orders" }).click()
  await expectPageHeading(page, "Your orders")
  await page.goBack()
  await expectPageHeading(page, "Add an address")
  expect(await held()).toEqual(typed)
  await expect(box).toBeChecked()
  await expect(refused.filter({ visible: true })).toHaveCount(0)
  await expectAccessible(page)
  await expectNoOverflow(page)

  // The shopper types on and signs out in the page, and another one signs in there.
  await visibleField(main, "Landmark").fill("Opposite the lake")
  await nav.getByRole("link", { name: "Your details" }).click()
  await main.getByRole("button", { name: "Sign out" }).filter({ visible: true }).click()
  await expect(page).toHaveURL("/")
  const next = await registerCiShopper(context.request)
  await page.getByRole("banner").getByRole("link", { name: "Sign in", exact: true }).click()
  await expectPageHeading(page, "Sign in")
  await visibleField(main, "Email").fill(next.email)
  await main.getByLabel("Password", { exact: true }).fill(next.password)
  await main.getByRole("button", { name: "Sign in" }).click()
  await expectPageHeading(page, "Your orders")
  await add()
  expect(await held()).toEqual(labels.map(() => ""))
})

test("signed in, checkout shows the account's contact and saved addresses, copies the chosen one, and keeps a new one only while its box is ticked", async ({
  page,
  context,
}) => {
  await installCheckoutFakes(context, "dismiss")
  const session = await signIn(page, context)
  const request = context.request
  await store(request, "/store/customers/me/addresses", session, {
    first_name: "Priya",
    last_name: "Sen",
    phone: "+919830012345",
    address_1: "Flat 4B, Rosewood Apartments",
    address_2: "12 Lake Road, Ballygunge",
    city: "Kolkata",
    province: "in-wb",
    postal_code: "700029",
    country_code: "in",
    metadata: { v: 1, landmark: null },
    is_default_shipping: true,
  })
  const main = page.getByRole("main")
  await page.goto(PIECE)
  await main.getByRole("button", { name: "Add to bag", exact: true }).click()
  await expect(page.getByRole("dialog", { name: "Added to your bag" })).toBeVisible()
  const cartId = (await context.cookies()).find((cookie) => cookie.name === "ak_cart")!.value
  // The cart is the shopper's once Pay ties it to them, so it answers their token.
  const cartAddress = async () => {
    const { cart: read } = (await store(
      request,
      `/store/carts/${cartId}?fields=email,shipping_address.address_1`,
      session
    )) as { cart: { email: string; shipping_address: { address_1: string } } }
    return read
  }

  await page.goto("/checkout")
  await expectPageHeading(page, "Check out")
  const contact = main.getByRole("region", { name: "Contact" })
  await expect(contact).toContainText("Signed in")
  await expect(contact).toContainText("Asha Sen")
  await expect(contact.getByRole("textbox", { name: "Email" })).toHaveCount(0)
  const saved = main.getByRole("radio", { name: /Flat 4B, Rosewood Apartments/ })
  await expect(saved).toBeChecked()
  await expect(visibleField(main, "PIN code")).toHaveCount(0)
  await expect(main.getByRole("status").filter({ hasText: "and reaches you" })).toBeVisible()
  await expectAccessibleAtBothWidths(page)

  await visibleField(contact, "Mobile number").fill("9830012345")
  await main.getByRole("button", { name: /^Pay / }).click()
  // Its answer opens Checkout, which closes unpaid; the form then takes the answer's fields.
  await expect.poll(async () => (await openedCheckouts(page)).length).toBe(1)
  await expect(
    main.getByText("You closed the payment window. If you haven't paid in another tab,")
  ).toBeVisible()
  const copied = await cartAddress()
  expect(copied.shipping_address.address_1).toBe("Flat 4B, Rosewood Apartments")
  // The cart moved to the account, which gave it the account's email: none was sent.
  const { customer } = (await store(request, "/store/customers/me?fields=email", session)) as {
    customer: { email: string }
  }
  expect(copied.email).toBe(customer.email)

  // A new address, its box unticked: the cart takes it and the account does not.
  await main.getByRole("radio", { name: "A new address" }).check()
  const box = main.getByRole("checkbox", { name: "Save to my addresses" })
  await expect(box).toBeChecked()
  await fillAddress(main, "House 22, Station Road")
  await expectAccessibleAtBothWidths(page)
  await box.uncheck()
  await main.getByRole("button", { name: /^Pay / }).click()
  // Its answer opens Checkout, which closes unpaid; the form then takes the answer's fields.
  await expect.poll(async () => (await openedCheckouts(page)).length).toBe(2)
  await expect
    .poll(async () => (await cartAddress()).shipping_address.address_1)
    .toBe("House 22, Station Road")
  expect(await savedLines(request, session)).toEqual(["Flat 4B, Rosewood Apartments (default)"])

  // Ticked, the next Pay keeps it in the account beside the default.
  await expect(box).not.toBeChecked()
  await visibleField(main, "House, flat or building").fill("House 23, Station Road")
  await box.check()
  await main.getByRole("button", { name: /^Pay / }).click()
  // Its answer opens Checkout, which closes unpaid; the form then takes the answer's fields.
  await expect.poll(async () => (await openedCheckouts(page)).length).toBe(3)
  await expect
    .poll(() => savedLines(request, session))
    .toEqual(["Flat 4B, Rosewood Apartments (default)", "House 23, Station Road"])
})
