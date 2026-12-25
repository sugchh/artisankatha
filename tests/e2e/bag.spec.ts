import {
  expect,
  request as newRequest,
  test,
  type APIRequestContext,
  type Locator,
  type Page,
  type Route,
} from "@playwright/test"

import { adminApi, stockOf } from "./admin-api"
import { signInCiShopper } from "./ci-shopper"
import {
  CRAFT_LINE,
  enlargeText,
  expectAccessible,
  expectBarReserved,
  expectCardsPerRow,
  expectFieldValuesWhole,
  expectFocusNeverBehindBar,
  expectNoOverflow,
  expectPageEndClearOfBar,
  expectPageHeading,
  expectTextInsideBoxes,
  openOverPinnedRow,
  waitForStreamedSections,
} from "./browse/checks"
import {
  installCheckoutFakes,
  installTurnstileFake,
  payHeldCheckout,
  type CheckoutScenario,
} from "./checkout/fakes"
import { fillAddress, holdBar } from "./checkout/journey"
import { BACKEND as BACKEND_URL } from "./stack/addresses"

// Brought whole from the old repo in lesson 74 (ADR 0011), with checkout/fakes.ts, which one of its
// checkout cases imports. The case of a plain form post runs, and since lesson 76 the second copy
// refused and the two shoppers who hold the last piece, which open the drawer. Since lesson 80 the
// phone's sheet and the quantity's case, which read the drawer's two notes (ADR 0084), and the
// empty bag at 360 px, which counts four of the newest pieces where the old store showed two (ADR
// 0073). Since lesson 82 the bag page's toast with its Undo and its six seconds, its words with the
// text enlarged, and offline at 360 px (ADR 0086). Since lesson 83 the changed bag: a sold piece
// that stops Checkout, and Update my bag at both widths (ADR 0087). Since lesson 111 the delivery
// check's cases: a page left open across a deploy, and offline at 360 px. Since lesson 122 the bag
// page's journey and the made-to-order line, which read the summary's hold note and ticks (ADR
// 0137). Since ADR 0158 the first add, which opens over the header's row. The rest wait for their
// slice: the toast cases that read the footer's Legal links for slice 70, the checkout for slice 57,
// and the quantity buttons and Remove posted with the page's scripts blocked for
// slice 84, since this store's steppers need a script. Since lesson 106 a piece's page reads its
// facts from the catalogue's product route (ADR 0114). Every case opens its piece by the stock
// line, which states the count the availability route reads at each request (ADR 0077, ADR 0137).
// This stack signs in a new shopper for each case (ci-shopper.ts), so the old reset of the CI
// customer before the run has nothing to reset and is left out. The journey changes a basket's
// stock through Admin, which drops every page's cached catalogue, so it is a project of its own,
// after the phone's and the laptop's and before the revalidation journey, as in the old store.
//
// The bag journey (04 T5.2, T5.3, E.4.6, E.1; 03 §5.1): a shopper presses
// "Add to bag" on a product page, and the piece goes into a
// cart held by the `ak_cart` cookie while the drawer confirms it. The piece
// is a Sabai basket no other journey reads, a batch of three in the seed;
// the journey leaves one in stock through Admin's inventory routes while it
// runs and puts the three back, so the page offers a quantity-1 piece: a
// second copy is refused and the button says "View bag". A bag reserves
// nothing, so two shoppers hold the same last piece and a third still sees
// it on sale. A page left open across a deploy, whose action ids the server
// no longer has, shows the notice and keeps what was typed. The drawer comes
// from the right at 1280 px and rises as a bottom sheet with its grabber at
// 360 px (05 §7.18, ADR-144); Keep browsing closes either and gives the focus
// back. Axe on the open drawer and sheet, nothing overflowing the viewport.
//
// The header's bag link counts the bag on the page the piece was added from
// and on the next one, and shows no count without a bag or with an empty
// one. A second basket, left at its three, takes a quantity on its product
// page, stopped at what can still be added, and the bag page lists it in
// Haat (05 §7.18, §8.7): minus, plus and Remove change the line and the
// sums; Remove shows the toast "Removed <piece>." whose Undo takes the focus
// and puts the line back with its quantity, or says why it cannot (ADR-144);
// the toast is gone on a return to the page, as the drawer is; the empty bag
// shows its chalk aside over its one heading and "Just in at the stall"
// (05 §8.8, ADR-244);
// a failure shows as a toast that fades and stays under its line; a
// made-to-order line keeps its quantity and the bag says cash on delivery
// isn't offered for it; and a piece that sells while it is in a bag says so
// and stops "Checkout". A changed bag (05 §7.18, ADR-145): the batch's stock
// lowered below what the bag holds and the basket's last piece held by a
// reservation, both through Admin and both put back, shows "Two pieces have
// changed" above the lines, each line's words, and a Checkout waiting on
// it, at 1280 and 360 px; "Update my bag" lowers the one line and takes the
// other out, and Checkout is on. On a phone the buy bar carries the total and
// Checkout to the checkout (ADR-142). While a toast shows, the page keeps its
// room as well as the bar's, so scrolled to the end the footer's legal row
// is clear of it at 1280 and 360 px; it keeps the room while it fades out
// and gives it back once gone (ADR-193); the bar takes its own room after the
// page's end, so it meets the screen's foot there, and with the text enlarged
// a keyboard walk through the bag and the checkout leaves no control entirely
// behind it (ADR-195); a removal's and a failure's toast keep their words
// and buttons inside the slip at 360, 390 and 768 px (ADR-196); the toast's
// room is its slip's measured height and gap, so with the text enlarged at
// 360 and 390 px a keyboard walk through the bag leaves no control entirely
// behind a removal's toast and the page's end scrolls clear of it
// (ADR-219); and the bag
// with a piece and the checkout keep every word inside its box and every
// field's value whole at 360 to 1440 px, the summary going under the lines
// and the form at 1024 px (ADR-197, ADR-199). Every
// button is a plain submit button
// and the bar's Checkout a link: the journey repeats with the page's script
// files blocked. Axe on the bag page at 1280 and 360 px. Offline at 360 px
// (ADR-330): Add to bag from the buy bar and the delivery check stay on the
// piece's page, each with the connection notice in its own place and the
// focus on it, the PIN as typed; a bag line's plus keeps the line and its
// quantity with the notice under it, focused; and a removal's Undo pressed
// offline keeps the toast's Undo; back online, each press works.

const HANDLE = "bird-motif-lidded-basket"
const BASKET = `/products/${HANDLE}`
const REFUSED = "We don't have that many of this piece. Try a smaller number."
const STALE = "This page is out of date. Refresh it to carry on."
// The connection notice's title and line (05 §7.7, ADR-330).
const UNANSWERED = "We didn't hear back from the stall"
const CHECK_CONNECTION = "Check your connection, then try again."

// The batch piece, ₹950 each: three in stock, save for one while the changed bag's journey runs.
const BATCH = {
  handle: "blue-accent-lidded-basket",
  path: "/products/blue-accent-lidded-basket",
  title: "Blue Accent Lidded Basket",
}
// The seed's made-to-order piece, ₹6,800: never offered for cash on delivery.
const BEDSPREAD = {
  path: "/products/bird-vine-medallion-bedspread",
  title: "Bird & Vine Medallion Bedspread",
}

/** The bag's toast (05 §7.8): the one at a time, at the screen's foot. */
const toastOf = (page: Page) => page.locator("[data-toast]")

/**
 * Scrolls to the end of the page while a toast shows: the page keeps the
 * toast's room as well as the buy bar's (05 §6.1, ADR-193), so the footer's
 * legal row, the seller's line and the legal links, last on a phone, is in
 * view above the toast. With the text enlarged on a phone the bar and the
 * toast can leave less of the screen than the two need (140 px of 740 at
 * 360 px and 200 %), so there the links are read in view in part, and each
 * part still ends above the toast's top (ADR-219).
 */
async function expectPageEndClearOf(page: Page, toast: Locator, { whole = true } = {}) {
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  const footer = page.getByRole("contentinfo")
  const toastTop = (await toast.boundingBox())!.y
  const last = footer.getByRole("navigation", { name: "Legal" })
  for (const part of [footer.getByText(/^© \d{4} .+\. Prices in rupees\.$/), last]) {
    if (whole) await expect(part).toBeInViewport({ ratio: 1 })
    const box = (await part.boundingBox())!
    expect(box.y + box.height).toBeLessThanOrEqual(toastTop)
  }
  if (!whole) await expect(last).toBeInViewport()
}

/** Waits for the toast to come to rest: it rises 8 px as it fades in. */
const toastAtRest = (toast: Locator) =>
  toast.evaluate((node) => Promise.all(node.getAnimations().map((run) => run.finished)))

/**
 * The toast keeps its parts inside its slip, and the slip inside the screen
 * (WCAG 2.2 1.4.4): the icon, the message, Undo and Close each inside the
 * slip's padding, and every line of words inside its own box, none drawn
 * under a button. From 768 px the slip also stops at the page's margin on
 * the right, as on the left (ADR-196). Measured once the toast is at rest.
 */
async function expectToastInside(toast: Locator) {
  await toastAtRest(toast)
  const escapes = await toast.evaluate((slip) => {
    type Box = Readonly<{ left: number; right: number; top: number; bottom: number }>
    const inside = (box: Box, frame: Box) =>
      box.left >= frame.left - 0.5 &&
      box.right <= frame.right + 0.5 &&
      box.top >= frame.top - 0.5 &&
      box.bottom <= frame.bottom + 0.5
    const overlaps = (a: Box, b: Box) =>
      a.left < b.right - 0.5 &&
      b.left < a.right - 0.5 &&
      a.top < b.bottom - 0.5 &&
      b.top < a.bottom - 0.5
    const name = (part: Element) =>
      `${part.tagName.toLowerCase()} "${(part.getAttribute("aria-label") ?? part.textContent ?? "").trim().slice(0, 30)}"`
    const found: string[] = []
    const outer = slip.getBoundingClientRect()
    const style = getComputedStyle(slip)
    // The box inside the slip's padding.
    const content: Box = {
      left: outer.left + parseFloat(style.paddingLeft),
      right: outer.right - parseFloat(style.paddingRight),
      top: outer.top + parseFloat(style.paddingTop),
      bottom: outer.bottom - parseFloat(style.paddingBottom),
    }
    if (!inside(outer, { left: 0, top: 0, right: innerWidth, bottom: innerHeight })) {
      found.push("the slip outside the screen")
    }
    if (innerWidth >= 768 && outer.right > innerWidth - outer.left + 0.5) {
      found.push(
        `the slip ${(outer.right - innerWidth + outer.left).toFixed(0)} px past the margin`
      )
    }
    for (const part of slip.querySelectorAll("svg, p, button")) {
      if (!inside(part.getBoundingClientRect(), content)) {
        found.push(`${name(part)} outside the slip`)
      }
    }
    const buttons = [...slip.querySelectorAll("button")]
    const walker = document.createTreeWalker(slip, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const owner = node.parentElement!
      const box = owner.getBoundingClientRect()
      const range = document.createRange()
      range.selectNodeContents(node)
      for (const line of range.getClientRects()) {
        const words = `"${line.width.toFixed(0)} px of ${node.textContent?.trim().slice(0, 30)}"`
        if (line.left < box.left - 0.5 || line.right > box.right + 0.5) {
          found.push(`${words} outside its ${name(owner)}`)
        }
        for (const button of buttons) {
          if (!button.contains(owner) && overlaps(line, button.getBoundingClientRect())) {
            found.push(`${words} under ${name(button)}`)
          }
        }
      }
    }
    return found
  })
  expect(escapes).toEqual([])
}

/** Answers the bag's action posts as Next does for an id the new build does not have. */
const answerAsAfterADeploy = (page: Page) =>
  page.route("**/*", (route) =>
    route.request().method() === "POST" && route.request().headers()["next-action"]
      ? route.fulfill({
          status: 404,
          headers: { "x-nextjs-action-not-found": "1", "content-type": "text/plain" },
          body: "Server action not found.",
        })
      : route.fallback()
  )

test.describe.configure({ mode: "serial" })

let backend: APIRequestContext
let stock: Awaited<ReturnType<typeof stockOf>>
let batchStock: Awaited<ReturnType<typeof stockOf>>

test.beforeAll(async () => {
  backend = await newRequest.newContext({ baseURL: BACKEND_URL })
  const api = await adminApi(backend)
  stock = await stockOf(api, HANDLE)
  batchStock = await stockOf(api, BATCH.handle)
  await stock.set(1)
})

// Checking out needs an account (TMA.8, ADR-226): each journey's own browser
// is the CI test customer's, so its Checkout opens the checkout.
test.beforeEach(async ({ context }) => {
  await signInCiShopper(context)
})

test.afterAll(async () => {
  await stock.set(stock.stocked)
  await batchStock.set(batchStock.stocked)
  await backend.dispose()
})

const buyRow = (page: Page) => ({
  // The buy row's own button; on a phone the buy bar's "Add to bag, ₹…" submits the same form.
  add: page.getByRole("main").getByRole("button", { name: "Add to bag", exact: true }),
  viewBag: page.getByRole("main").getByRole("link", { name: "View bag" }),
})

/** The header's bag link, whatever it counts. */
const bagLink = (page: Page) => page.getByRole("banner").getByRole("link", { name: /^Bag/ })

/** The bag page's line for a piece, and its buttons. */
const bagLine = (page: Page, title: string) => {
  const line = page.getByRole("main").getByRole("listitem").filter({ hasText: title })
  return {
    line,
    minus: line.getByRole("button", { name: `Decrease quantity of ${title}` }),
    plus: line.getByRole("button", { name: `Increase quantity of ${title}` }),
    remove: line.getByRole("button", { name: `Remove ${title}` }),
    quantity: line.getByRole("group", { name: `Quantity of ${title}` }),
  }
}

/** The product page's quantity choice. */
const quantityChoice = (page: Page) => {
  const group = page.getByRole("main").getByRole("group", { name: "Quantity", exact: true })
  return {
    group,
    minus: group.getByRole("button", { name: "Decrease quantity" }),
    plus: group.getByRole("button", { name: "Increase quantity" }),
  }
}

/** The order summary's rows, as "Subtotal₹950". */
const summary = (page: Page) =>
  page.getByRole("region", { name: "Order summary" }).locator("dl > div")

/** Opens the batch piece's page: three on sale, a quantity to choose. */
async function openBatch(page: Page) {
  await page.goto(BATCH.path)
  await expect(page.getByRole("main").getByText("3 left in this batch")).toBeVisible()
  await expect(buyRow(page).add).toBeVisible()
}

/** Every script file a page has fetched, by path. */
const scriptsOf = (page: Page) =>
  page.evaluate(() =>
    performance
      .getEntriesByType("resource")
      .map((entry) => new URL(entry.name).pathname)
      .filter((path) => path.endsWith(".js"))
      .sort()
  )

/**
 * Fetches no link ahead on a page. A page that still waits behind its loader fetches the shell of
 * another page's link, and a small script of that page's comes with it (ADR 0159), so a case that
 * reads a page's own scripts stops them. The answer lets them go on.
 */
async function withoutPrefetches(page: Page): Promise<() => Promise<void>> {
  const stop = (route: Route) =>
    route.request().headers()["next-router-prefetch"] ? route.abort() : route.fallback()
  await page.route("**/*", stop)
  return () => page.unroute("**/*", stop)
}

/** Opens the basket's page, its buy row read live: one left, on sale. */
async function openBasket(page: Page) {
  await page.goto(BASKET)
  await expect(page.getByRole("main").getByText("1 left in this batch")).toBeVisible()
  await expect(buyRow(page).add).toBeVisible()
}

/** The drawer an add opens: a side drawer from 768px, a bottom sheet below. */
const addedDrawer = (page: Page) => page.getByRole("dialog", { name: "Added to your bag" })

/** Presses "Add to bag" and answers the open drawer. */
async function addToBag(page: Page): Promise<Locator> {
  await buyRow(page).add.click()
  const drawer = addedDrawer(page)
  await expect(drawer).toBeVisible()
  return drawer
}

/** The changed bag's notice above the lines (05 §7.18): a warning, a status region. */
const changedNotice = (page: Page) =>
  page.getByRole("main").getByRole("status").filter({ hasText: "have changed." })

/**
 * Puts two of the batch and the bird basket in the bag; then, through Admin,
 * leaves one of the batch and holds the basket's last piece by a reservation,
 * and opens the bag. The bag reads both live (ADR-145): "Two pieces have
 * changed", each line's words, and the Checkout it is handed disabled with
 * the notice as its reason, the sums the cart's own. "Update my bag" lowers
 * the batch to the one left and takes the basket out, in one press: the
 * notice goes, the status region says the new subtotal, the focus goes to
 * the heading, and the Checkout it is handed is a link. Both changes are put
 * back however it ends.
 */
async function fixAChangedBag(page: Page, checkout: (state: "button" | "link") => Locator) {
  await openBatch(page)
  await quantityChoice(page).plus.click()
  await addToBag(page)
  await openBasket(page)
  await addToBag(page)

  await batchStock.set(1)
  const release = await stock.reserve(1)
  try {
    await page.goto("/bag")
    await expectPageHeading(page, "Your bag")
    const notice = changedNotice(page)
    await expect(notice).toContainText(
      "Two pieces have changed. Update your bag to carry on to checkout."
    )
    const batch = bagLine(page, BATCH.title)
    const basket = bagLine(page, "Bird Motif Lidded Basket")
    await expect(batch.line).toContainText("Only 1 left now.")
    await expect(basket.line).toContainText("Sold while it waited in your bag.")
    // Each line keeps its own fix too: minus to what is left, and Remove.
    await expect(batch.minus).toBeVisible()
    await expect(basket.remove).toBeVisible()
    // Nothing changed while the bag was read: the cart's own sums, Checkout waiting.
    await expect(summary(page)).toHaveText(["Subtotal₹3,150", "DeliveryFree", "Total₹3,150"])
    await expect(checkout("button")).toHaveAttribute("aria-disabled", "true")
    await expect(checkout("button")).toHaveAccessibleDescription(
      "Two pieces have changed. Update your bag to carry on to checkout."
    )
    await expect(checkout("link")).toHaveCount(0)
    await expectAccessible(page)
    await expectNoOverflow(page)

    await notice.getByRole("button", { name: "Update my bag" }).click()
    await expect(changedNotice(page)).toHaveCount(0)
    await expect(basket.line).toHaveCount(0)
    await expect(batch.line).toContainText("Quantity 1")
    await expect(summary(page)).toHaveText(["Subtotal₹950", "Delivery₹99", "Total₹1,049"])
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeFocused()
    await expect(page.getByText("Your bag is updated. Subtotal ₹950.")).toHaveCount(1)
    await expect(bagLink(page)).toHaveAccessibleName("Bag, 1 piece")
    await expect(checkout("link")).toHaveAttribute("href", "/checkout")
    await expect(checkout("button")).toHaveCount(0)
    await expectAccessible(page)
  } finally {
    await release()
    await batchStock.set(batchStock.stocked)
  }
}

test("Add to bag puts the piece in a cookie cart, opens the drawer and turns the button to View bag", async ({
  page,
  context,
}) => {
  await openBasket(page)
  // A shopper without the cookie: the header's bag is the outline alone,
  // named "Bag", with no count (ADR-252).
  await expect(bagLink(page)).toHaveAccessibleName("Bag")
  await expect(bagLink(page)).toHaveText("", { useInnerText: true })
  // A quantity-1 piece shows no quantity choice.
  await expect(quantityChoice(page).group).toHaveCount(0)
  // The drawer opens over the header's pinned row, which stays where it was (ADR-253).
  const drawer = addedDrawer(page)
  await openOverPinnedRow(page, buyRow(page).add, drawer)

  // Only what confirms the add: the line, the bag's subtotal with its count,
  // the free-delivery and cash-on-delivery notes and the three ways on. No editing.
  await expect(drawer.getByRole("heading", { level: 2, name: "Added to your bag" })).toBeFocused()
  await expect(drawer).toContainText("Bird Motif Lidded Basket")
  await expect(drawer).toContainText("Sabai, Jhargram")
  await expect(drawer).toContainText("Quantity 1")
  // The photograph's alt is empty, since the name beside it says what it shows (ADR 0083).
  await expect(drawer.locator("img")).toHaveAttribute("alt", "")
  await expect(drawer.locator("dl")).toHaveText("Bag subtotal, 1 piece₹1,250")
  await expect(drawer.getByText("Add ₹250 more for free delivery.")).toBeVisible()
  // ₹1,250 of a small batch, within ₹5,000 and every piece allowing it.
  await expect(drawer.getByText("Cash on delivery is available for this bag.")).toBeVisible()
  await expect(drawer.getByText("Change quantities on the bag page.")).toBeVisible()
  // Delivery is said once, by the free-delivery note: its price is the
  // business record's, and nothing is left to work out at checkout.
  await expect(drawer).not.toContainText("worked out at checkout")
  await expect(drawer.getByRole("link", { name: "Checkout" })).toHaveAttribute("href", "/checkout")
  await expect(drawer.getByRole("link", { name: "View bag" })).toHaveAttribute("href", "/bag")
  await expect(drawer.getByRole("button", { name: "Keep browsing" })).toBeVisible()
  await expect(drawer.getByRole("button", { name: /Remove|Decrease|Increase/ })).toHaveCount(0)
  // The whole phrase, announced once the drawer has opened.
  await expect(drawer.getByRole("status")).toHaveText("Added. Subtotal ₹1,250.")
  // From 768 px a drawer from the right: the screen's full height, 440 px wide.
  const viewport = page.viewportSize()!
  const box = (await drawer.boundingBox())!
  expect(box.width).toBe(440)
  expect(box.x + box.width).toBeCloseTo(viewport.width, 0)
  expect(box.height).toBeCloseTo(viewport.height, 0)
  await expect(drawer.locator("[data-slot=sheet-grabber]")).toHaveCount(0)
  await expectAccessible(page)
  await expectNoOverflow(page)

  // The cart's id lives only in the cookie: httpOnly, SameSite=Lax, 30 days,
  // and over this stack's plain HTTP neither Secure nor prefixed (E.1).
  const cookie = (await context.cookies()).find((candidate) => candidate.name === "ak_cart")
  expect(cookie).toMatchObject({ httpOnly: true, sameSite: "Lax", secure: false, path: "/" })
  const days = (cookie!.expires - Date.now() / 1000) / 86_400
  expect(days).toBeGreaterThan(29)
  expect(days).toBeLessThanOrEqual(30)
  expect(await page.evaluate(() => document.cookie)).not.toContain("ak_cart")

  // The bag holds the one piece on sale: the button behind the drawer is now
  // "View bag", and closing the drawer gives it the focus back.
  await drawer.getByRole("button", { name: "Close bag" }).click()
  await expect(drawer).toBeHidden()
  await expect(buyRow(page).viewBag).toBeFocused()
  await expect(buyRow(page).viewBag).toHaveAttribute("href", "/bag")
  await expect(buyRow(page).add).toHaveCount(0)

  // The header counts the bag on the page the piece was added from, the
  // count alone in its badge, named in full and never a live region.
  await expect(bagLink(page)).toHaveAccessibleName("Bag, 1 piece")
  await expect(bagLink(page)).toHaveText("1", { useInnerText: true })
  await expect(bagLink(page)).not.toHaveAttribute("aria-live")

  // The state is the server's, read from the cookie cart at each request.
  await page.reload()
  await expect(buyRow(page).viewBag).toBeVisible()
  await expect(buyRow(page).add).toHaveCount(0)
  await expect(bagLink(page)).toHaveAccessibleName("Bag, 1 piece")

  // And on the next page opened, by a link and by its address.
  await page.getByRole("banner").getByRole("link", { name: "Crafts of India" }).click()
  await expect(page.getByRole("heading", { level: 1, name: "Crafts of India" })).toBeVisible()
  await expect(bagLink(page)).toHaveAccessibleName("Bag, 1 piece")
  await page.goto("/shop")
  await expect(bagLink(page)).toHaveAccessibleName("Bag, 1 piece")
  await expectAccessible(page)
})

test("a second copy of a quantity-1 piece is refused in plain words and the button says View bag", async ({
  page,
  context,
}) => {
  // Two tabs of one shopper, both offering the piece.
  await openBasket(page)
  const second = await context.newPage()
  await openBasket(second)

  await addToBag(page)

  // The second tab still shows "Add to bag": its press is the second copy.
  await buyRow(second).add.click()
  await expect(second.getByRole("main").getByText(REFUSED)).toBeVisible()
  await expect(buyRow(second).viewBag).toBeVisible()
  await expect(buyRow(second).add).toHaveCount(0)
  await expect(second.getByRole("dialog")).toHaveCount(0)
  await expectAccessible(second)
})

test("two shoppers hold the same last piece in their bags, and it stays on sale", async ({
  browser,
  baseURL,
}) => {
  const shoppers = await Promise.all([
    browser.newContext({ baseURL }),
    browser.newContext({ baseURL }),
  ])
  try {
    for (const shopper of shoppers) {
      const page = await shopper.newPage()
      await openBasket(page)
      const drawer = await addToBag(page)
      await expect(drawer.getByRole("status")).toHaveText("Added. Subtotal ₹1,250.")
    }
    // A bag reserves nothing: a third shopper is still offered the piece.
    const third = await browser.newContext({ baseURL })
    try {
      await openBasket(await third.newPage())
    } finally {
      await third.close()
    }
  } finally {
    await Promise.all(shoppers.map((shopper) => shopper.close()))
  }
})

test("Add to bag works before the page's scripts arrive, as a plain form post", async ({
  page,
}) => {
  // The page's own HTML and its inline scripts load; its script files never do.
  await page.route("**/_next/static/**/*.js*", (route) => route.abort())
  await openBasket(page)

  await Promise.all([page.waitForEvent("load"), buyRow(page).add.click()])
  await expect(buyRow(page).viewBag).toBeVisible()
  await expect(buyRow(page).add).toHaveCount(0)
  // The page that answers the post counts the bag in its header.
  await expect(bagLink(page)).toHaveAccessibleName("Bag, 1 piece")
})

test("a page left open across a deploy shows the notice on both forms and keeps the PIN", async ({
  page,
}) => {
  await openBasket(page)
  // The new build has neither the old build's files, so the drawer's code
  // cannot be fetched, nor the page's action ids: Next answers those with 404
  // and this header. The page stays in place: after a reload it could not
  // hydrate here, and no notice would show.
  await page.route("**/_next/static/**", (route) => route.abort())
  await page.route("**/*", (route) =>
    route.request().method() === "POST" && route.request().headers()["next-action"]
      ? route.fulfill({
          status: 404,
          headers: { "x-nextjs-action-not-found": "1", "content-type": "text/plain" },
          body: "Server action not found.",
        })
      : route.fallback()
  )
  const main = page.getByRole("main")

  await buyRow(page).add.click()
  await expect(main.getByText(STALE)).toHaveCount(1)
  await expect(buyRow(page).add).toBeVisible()
  await expect(page.getByRole("dialog")).toHaveCount(0)

  const pin = main.getByLabel("PIN code")
  await pin.fill("700029")
  await main.getByRole("button", { name: "Check" }).click()
  await expect(main.getByText(STALE)).toHaveCount(2)
  await expect(pin).toHaveValue("700029")
  await expectAccessible(page)
})

test("a batch piece takes a quantity on its product page, stopped at what can still be added", async ({
  page,
}) => {
  await openBatch(page)
  const choice = quantityChoice(page)
  const main = page.getByRole("main")

  // One to three: minus stops at one, plus at what is available.
  await expect(choice.group.getByRole("status")).toHaveText("Quantity 1")
  await expect(choice.minus).toHaveAttribute("aria-disabled", "true")
  // The stock line gives the count, so nothing beside the buttons repeats it (ADR-244).
  await expect(choice.group.locator("..")).not.toContainText("available")
  await choice.plus.click()
  await expect(choice.group.getByRole("status")).toHaveText("Quantity 2")
  await choice.plus.click()
  await expect(choice.group.getByRole("status")).toHaveText("Quantity 3")
  await expect(choice.plus).toHaveAttribute("aria-disabled", "true")
  // A press at the stop changes nothing (Playwright presses a stopped button only when forced).
  await choice.plus.click({ force: true })
  await expect(choice.group.getByRole("status")).toHaveText("Quantity 3")
  await choice.minus.click()
  await expect(choice.group.getByRole("status")).toHaveText("Quantity 2")
  await expectAccessible(page)
  await expectNoOverflow(page)

  // That quantity goes into the bag. Keep browsing closes the drawer and
  // gives the focus back to the button that opened it.
  const drawer = await addToBag(page)
  await expect(drawer).toContainText("Quantity 2")
  await expect(drawer.locator("dl")).toHaveText("Bag subtotal, 2 pieces₹1,900")
  await expect(drawer.getByText("Your bag now gets free delivery.")).toBeVisible()
  await expect(drawer.getByRole("status")).toHaveText("Added. Subtotal ₹1,900.")
  await drawer.getByRole("button", { name: "Keep browsing" }).click()
  await expect(drawer).toBeHidden()
  await expect(buyRow(page).add).toBeFocused()
  await expect(bagLink(page)).toHaveAccessibleName("Bag, 2 pieces")

  // One more can be added: no quantity to choose, and "Add to bag" stays
  // until the bag holds all three.
  await expect(choice.group).toHaveCount(0)
  await expect(buyRow(page).add).toBeVisible()
  await addToBag(page)
  await page.getByRole("dialog").getByRole("button", { name: "Close bag" }).click()
  await expect(buyRow(page).viewBag).toBeVisible()
  await expect(bagLink(page)).toHaveAccessibleName("Bag, 3 pieces")
  await expect(main.getByText("3 left in this batch")).toBeVisible()
})

// Its photograph's alt is empty, as on a card, since the name beside it says what it shows, and the
// line reads that it loads, as the store's own case of a bag line did until the summary's hold note
// and ticks came (ADR 0083, ADR 0137).
test("the bag page lists the line, changes its quantity with plain buttons, removes it and keeps the header's count", async ({
  page,
  browser,
  baseURL,
}) => {
  await openBatch(page)
  await quantityChoice(page).plus.click()
  const drawer = await addToBag(page)
  await drawer.getByRole("link", { name: "View bag" }).click()

  // The page: one h1, the line with its piece's words, and sums that add up.
  await expect(page).toHaveURL(/\/bag$/)
  await expect(page).toHaveTitle(/^Your bag/)
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/)
  await expectPageHeading(page, "Your bag")
  const { line, minus, plus, remove, quantity } = bagLine(page, BATCH.title)
  await expect(line).toHaveCount(1)
  await expect(line.getByRole("link", { name: BATCH.title })).toHaveAttribute("href", BATCH.path)
  const photo = line.locator("img")
  await expect(photo).toHaveAttribute("alt", "")
  await expect(photo).toBeVisible()
  expect(await photo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
  // The craft and district with what is included, the stock line's small
  // form, the returns, the amount and what each costs (05 §7.18).
  await expect(line).toContainText("Sabai, Jhargram. One basket with lid.")
  await expect(line).toContainText("3 left in this batch")
  await expect(line).toContainText("Return it within 7 days of delivery and we'll pick it up free.")
  await expect(line).toContainText("₹1,900")
  await expect(line).toContainText("₹950 each")
  await expect(quantity).toContainText("Quantity 2")
  await expect(line).toContainText("1 more available")
  await expect(summary(page)).toHaveText(["Subtotal₹1,900", "DeliveryFree", "Total₹1,900"])
  await expect(
    page.getByRole("region", { name: "Order summary" }).getByRole("link", { name: "Checkout" })
  ).toHaveAttribute("href", "/checkout")
  // The count beside the h1, Keep browsing at the row's right, the stall's
  // promises under the summary, and no buy bar at this width.
  await expect(page.getByRole("main").getByText("2 pieces", { exact: true })).toBeVisible()
  await expect(page.getByRole("main").getByRole("link", { name: "Keep browsing" })).toHaveAttribute(
    "href",
    "/shop"
  )
  await expect(page.getByText("Free pickup if you return within 7 days")).toBeVisible()
  await expect(page.getByText("offered for this bag")).toHaveCount(0)
  await expect(page.locator('[data-buy-bar="total"]')).toBeHidden()
  await expect(
    page.getByText(
      "Adding a piece to your bag doesn't hold it. We hold your pieces for 10 minutes while you pay."
    )
  ).toBeVisible()
  await expectAccessible(page)
  await expectNoOverflow(page)

  // The page with a bag fetches the script files the page without one does,
  // so the budget check's cold load weighs this page's JavaScript (04 E.8).
  // Both are loaded as documents: this one was reached from the product page.
  const prefetchAgain = await withoutPrefetches(page)
  await page.reload()
  await expect(line).toHaveCount(1)
  await page.waitForLoadState("load")
  const cold = await browser.newContext({ baseURL })
  try {
    const empty = await cold.newPage()
    await withoutPrefetches(empty)
    await empty.goto("/bag")
    // The empty bag's heading is the page's one h1 (ADR-244).
    await expect(empty.getByRole("heading", { level: 1 })).toHaveText("Your bag is empty")
    await expect(bagLink(empty)).toHaveAccessibleName("Bag")
    await empty.waitForLoadState("load")
    // A page fetches its last chunk as it hydrates, a moment after its load event.
    await expect(async () => {
      expect(await scriptsOf(empty)).toEqual(await scriptsOf(page))
    }).toPass()
    expect((await scriptsOf(empty)).length).toBeGreaterThan(5)
    await expectAccessible(empty)
  } finally {
    await cold.close()
  }
  await prefetchAgain()

  // Plus: three, the most there is; the change is announced as one phrase,
  // and the header follows.
  // The page's own status region; the toast's holds the toast's words.
  const announced = page.getByRole("main").locator('p.sr-only[role="status"]')
  await plus.click()
  await expect(quantity).toContainText("Quantity 3")
  await expect(announced).toHaveText("Quantity 3. Subtotal ₹2,850.")
  await expect(plus).toHaveAttribute("aria-disabled", "true")
  await expect(plus).toHaveAccessibleDescription("No more available")
  await expect(plus).toBeFocused()
  await expect(summary(page)).toHaveText(["Subtotal₹2,850", "DeliveryFree", "Total₹2,850"])
  await expect(bagLink(page)).toHaveAccessibleName("Bag, 3 pieces")

  // Minus, twice: one, where minus stops, and the order is short of free delivery.
  // A press while a change is on its way is dropped, so each waits for the
  // last one's announcement.
  await minus.click()
  await expect(announced).toHaveText("Quantity 2. Subtotal ₹1,900.")
  await minus.click()
  await expect(announced).toHaveText("Quantity 1. Subtotal ₹950.")
  await expect(quantity).toContainText("Quantity 1")
  await expect(minus).toHaveAttribute("aria-disabled", "true")
  await expect(minus).toHaveAccessibleDescription("Quantity 1")
  await expect(line).not.toContainText("each")
  await expect(summary(page)).toHaveText(["Subtotal₹950", "Delivery₹99", "Total₹1,049"])
  await expect(page.getByText("Add ₹550 more for free delivery.")).toBeVisible()
  await expect(bagLink(page)).toHaveAccessibleName("Bag, 1 piece")

  // Remove: the line goes, and the toast says which piece went. Its Undo
  // takes the focus the vanished Remove held, and it waits for the shopper:
  // still there after the six seconds a toast without an action lasts.
  await remove.click()
  await expect(line).toHaveCount(0)
  const toast = toastOf(page)
  await expect(toast).toContainText(`Removed ${BATCH.title}.`)
  const undo = toast.getByRole("button", { name: "Undo" })
  await expect(undo).toBeFocused()
  // The words are the toast's polite region's, said once after the focused Undo.
  await expect(toast.getByRole("status")).toHaveText(`Removed ${BATCH.title}.`)
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your bag is empty")
  await expect(bagLink(page)).toHaveAccessibleName("Bag")
  await expect(bagLink(page)).toHaveText("", { useInnerText: true })

  // The empty bag (05 §8.8): its chalk aside over the page's one heading, the
  // way to the newest pieces and to the crafts, and the newest pieces, their
  // cards without the craft line "Just in" says; no "Good to know", which
  // the announcement bar says (ADR-244).
  const main = page.getByRole("main")
  await expect(main.getByRole("heading", { level: 1 })).toHaveText("Your bag is empty")
  await expect(main.getByText("Thaila khaali hai")).toHaveAttribute("lang", "hi-Latn")
  await expect(main.getByRole("link", { name: "See the newest pieces" })).toHaveAttribute(
    "href",
    "/shop"
  )
  await expect(main.getByRole("link", { name: "Browse the crafts of India" })).toHaveAttribute(
    "href",
    "/crafts"
  )
  await expect(main.getByRole("region", { name: "Good to know" })).toHaveCount(0)
  const justIn = main.getByRole("region", { name: "Just in at the stall" })
  await expect(justIn.getByRole("heading", { level: 3 })).toHaveCount(5)
  await expectCardsPerRow(justIn.getByRole("article"), 5)
  await expect(justIn.getByText(CRAFT_LINE)).toHaveCount(0)
  await expectAccessible(page)
  await expectPageEndClearOf(page, toast)
  await page.waitForTimeout(6_500)
  await expect(toast).toContainText(`Removed ${BATCH.title}.`)

  // Undo: the piece goes back with its quantity, through the add action; the
  // line's Remove takes the focus and the bag's new subtotal is announced.
  await undo.click()
  await expect(line).toHaveCount(1)
  await expect(toast).toHaveCount(0)
  await expect(quantity).toContainText("Quantity 1")
  await expect(remove).toBeFocused()
  await expect(announced).toHaveText("Added. Subtotal ₹950.")
  await expect(bagLink(page)).toHaveAccessibleName("Bag, 1 piece")

  // Removed again and the toast closed: the focus goes to the page's heading.
  await remove.click()
  await expect(toast).toContainText(`Removed ${BATCH.title}.`)
  await toast.getByRole("button", { name: "Close" }).click()
  await expect(toast).toHaveCount(0)
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused()

  // The toast is for this visit: back at the piece, the shopper adds it
  // again, and the bag they return to says nothing about a removal.
  await page.goBack()
  await expect(buyRow(page).add).toBeVisible()
  const again = await addToBag(page)
  await again.getByRole("link", { name: "View bag" }).click()
  await expect(bagLine(page, BATCH.title).line).toHaveCount(1)
  await expect(toastOf(page)).toHaveCount(0)

  // Nor does the drawer come back with the page it opened on.
  await page.goBack()
  await expect(buyRow(page).add).toBeVisible()
  await expect(page.getByRole("dialog")).toHaveCount(0)
})

test("Undo says why a piece that sold while it was out of the bag cannot come back", async ({
  page,
}) => {
  await openBasket(page)
  await addToBag(page)
  await page.goto("/bag")
  const { remove } = bagLine(page, "Bird Motif Lidded Basket")
  await remove.click()
  const toast = toastOf(page)
  await expect(toast).toContainText("Removed Bird Motif Lidded Basket.")
  // The last one sells to someone else while it is out of the bag.
  await stock.set(0)
  try {
    await toast.getByRole("button", { name: "Undo" }).click()
    // Medusa's refusal does not say whether it sold or is being paid for, so the toast says what is true of both.
    await expect(toast).toContainText(
      "We don't have enough of Bird Motif Lidded Basket left to put it back."
    )
    await expect(toast.getByRole("button", { name: "Undo" })).toHaveCount(0)
    await expect(toast.getByRole("button", { name: "Close" })).toBeFocused()
    // The bag stays empty. The old case counted the basket's list items, but the empty bag's Just
    // in shows four of the newest pieces here, the basket among them (ADR 0073, ADR 0086).
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your bag is empty")
    await expectAccessible(page)
  } finally {
    await stock.set(1)
  }
})

test("a failure shows as a toast that fades after six seconds, and stays under the line it was pressed on", async ({
  page,
}) => {
  await openBatch(page)
  const drawer = await addToBag(page)
  await drawer.getByRole("link", { name: "View bag" }).click()
  const { line, plus } = bagLine(page, BATCH.title)
  await expect(line).toHaveCount(1)
  // A page left open across a deploy: the new build has no such action.
  await answerAsAfterADeploy(page)

  await plus.click()
  const toast = toastOf(page)
  await expect(toast).toContainText(STALE)
  await expect(line.getByText(STALE)).toBeVisible()
  // The pressed button keeps the focus: its line is still there.
  await expect(plus).toBeFocused()
  await page.mouse.move(0, 0)
  await expect(toast).toHaveCount(0, { timeout: 9_000 })
  await expect(line.getByText(STALE)).toBeVisible()
})

test("a made-to-order line keeps its quantity, and the bag says cash on delivery isn't offered for it", async ({
  page,
}) => {
  await page.goto(BEDSPREAD.path)
  const drawer = await addToBag(page)
  await expect(drawer.getByText("Cash on delivery isn't offered for this bag.")).toBeVisible()
  await drawer.getByRole("link", { name: "View bag" }).click()

  const { line, minus, plus, quantity } = bagLine(page, BEDSPREAD.title)
  await expect(line).toHaveCount(1)
  await expect(line).toContainText("Made to order, 21 to 28 days")
  await expect(line).toContainText("You can't return this piece (made to order).")
  await expect(line.getByText("Quantity 1", { exact: true })).toBeVisible()
  for (const stepper of [minus, plus, quantity]) await expect(stepper).toHaveCount(0)
  // The card in the summary column, with the shared rule's reason (05 §8.7, ADR-169).
  const main = page.getByRole("main")
  await expect(
    main.getByText("Cash on delivery isn't offered for this bag", { exact: true })
  ).toBeVisible()
  await expect(main).toContainText(
    "Bird & Vine Medallion Bedspread is made to order and can't be paid for on delivery, so this order needs paying online."
  )
  // No tick under it promises what the card refuses.
  await expect(main.getByText("Cash on delivery on bags up to ₹5,000")).toHaveCount(0)
  await expect(main.getByText("Free pickup if you return within 7 days")).toBeVisible()
  await expectAccessible(page)
  await expectNoOverflow(page)
})

test("a piece that sells while it is in a bag says so, stays in the list, and stops Checkout until it is removed", async ({
  page,
}) => {
  await openBasket(page)
  await addToBag(page)
  // The last one sells to someone else.
  await stock.set(0)
  try {
    await page.goto("/bag")
    const { line, plus, remove } = bagLine(page, "Bird Motif Lidded Basket")
    await expect(line).toHaveCount(1)
    await expect(line).toContainText("Sold while it waited in your bag.")
    await expect(line.getByText("Quantity 1", { exact: true })).toBeVisible()
    await expect(plus).toHaveCount(0)
    // The bag cannot be checked out as it stands, and says why above the lines.
    const checkOut = page
      .getByRole("region", { name: "Order summary" })
      .getByRole("button", { name: "Checkout" })
    await expect(checkOut).toHaveAttribute("aria-disabled", "true")
    await expect(checkOut).toHaveAccessibleDescription(
      "One piece has changed. Update your bag to carry on to checkout."
    )
    await expect(page.getByRole("link", { name: "Checkout" })).toHaveCount(0)
    await expectAccessible(page)

    await remove.click()
    await expect(page.getByRole("heading", { level: 1, name: "Your bag is empty" })).toBeVisible()
  } finally {
    await stock.set(1)
  }
})

// The store's own, for a bag that waited (ADRs 0083 and 0194): three spectacle cases, ₹550 each and three
// in stock, that no other journey reads. The operator changes one through Admin while the other shopper's checkout is open.
const CASES = [
  { handle: "terracotta-floral-spectacle-case", title: "Terracotta Floral Spectacle Case" },
  { handle: "cream-pink-green-spectacle-case", title: "Cream Pink & Green Spectacle Case" },
] as const
const OPENED = {
  handle: "green-leaf-pattern-spectacle-case",
  title: "Green Leaf Pattern Spectacle Case",
}

/** What the operator does to a spectacle case in Admin. */
async function operatorOf(handle: string) {
  const api = await adminApi(backend)
  const { products } = (await api.get(`/admin/products?handle=${handle}&fields=variants.id`)) as {
    products: { id: string; variants: { id: string }[] }[]
  }
  const { id, variants } = products[0]!
  return {
    price: (amount: number) =>
      api.post(`/admin/products/${id}/variants/${variants[0]!.id}`, {
        prices: [{ currency_code: "inr", amount }],
      }),
    /** A sale of it as a price list, and what ends it. */
    sale: async (amount: number) => {
      const { price_list } = (await api.post("/admin/price-lists", {
        ...{ title: "Puja sale", description: "Pieces of the season", type: "sale" },
        ...{
          status: "active",
          prices: [{ currency_code: "inr", amount, variant_id: variants[0]!.id }],
        },
      })) as { price_list: { id: string } }
      return () => api.delete(`/admin/price-lists/${price_list.id}`)
    },
    status: (status: "published" | "draft") => api.post(`/admin/products/${id}`, { status }),
  }
}

/** The checkout with these pieces in the bag, the address filled in and cash chosen. */
async function cashCheckoutOf(
  page: Page,
  pieces: readonly Readonly<{ handle: string }>[],
  scenario: CheckoutScenario = "dismiss"
) {
  await installCheckoutFakes(page.context(), scenario)
  await installTurnstileFake(page.context())
  const main = page.getByRole("main")
  for (const { handle } of pieces) {
    await page.goto(`/products/${handle}`)
    await addToBag(page)
  }
  await page.goto("/checkout")
  await expectPageHeading(page, "Check out")
  await fillAddress(page)
  await main.getByRole("radio", { name: /^Cash on delivery/ }).check()
  return {
    main,
    /** The order's total, as the summary over the form says it. */
    total: main
      .getByRole("region", { name: "Your order" })
      .getByText(/^Total/)
      .locator(".."),
    place: main.getByRole("button", { name: "Place order" }),
  }
}

test("the bag and the checkout show today's price as they open, dearer, cheaper and once a sale ended, and the first press goes through", async ({
  page,
}) => {
  const operator = await operatorOf(OPENED.handle)
  const { main, total, place } = await cashCheckoutOf(page, [OPENED])
  await expect(total).toHaveText("Total₹649")
  const shows = async (price: string, due: string) => {
    await page.goto("/bag")
    await expect(bagLine(page, OPENED.title).line).toContainText(price)
    await expect(summary(page)).toHaveText([`Subtotal${price}`, "Delivery₹99", `Total${due}`])
  }
  try {
    await shows("₹550", "₹649")
    await operator.price(750)
    await shows("₹750", "₹849")
    await operator.price(550)
    const ended = await operator.sale(350)
    await shows("₹350", "₹449")
    await ended()
    await shows("₹550", "₹649")

    await operator.price(450)
    await page.goto("/checkout")
    await expect(total).toHaveText("Total₹549")
    await fillAddress(page)
    await main.getByRole("radio", { name: /^Cash on delivery/ }).check()
    await place.click()
    await expectPageHeading(page, /^Order AK-\d+$/)
    await expect(main.getByText("₹549").first()).toBeVisible()
  } finally {
    await operator.price(550)
  }
})

test("a bag that is being paid for in one tab keeps its price in another, and its payment makes the order", async ({
  page,
}) => {
  const operator = await operatorOf(OPENED.handle)
  const { main } = await cashCheckoutOf(page, [OPENED], "hold")
  try {
    await main.getByRole("radio", { name: /^Pay online/ }).check()
    await main.getByRole("button", { name: "Pay ₹649" }).click()
    await expect(holdBar(page)).toBeVisible()
    await operator.price(750)

    const tab = await page.context().newPage()
    await tab.goto("/bag")
    await expect(summary(tab)).toHaveText(["Subtotal₹550", "Delivery₹99", "Total₹649"])
    await tab.goto("/checkout")
    await expect(tab.getByRole("main").getByText("₹649").first()).toBeVisible()
    await tab.close()

    await payHeldCheckout(page)
    await expectPageHeading(page, /^Order AK-\d+$/)
    await expect(main.getByText("₹649").first()).toBeVisible()
  } finally {
    await operator.price(550)
  }
})

test("a bag that waited while its price moved is told the new total at Place order, by the words and the summary, and is ordered at it", async ({
  page,
}) => {
  const operator = await operatorOf(CASES[0].handle)
  const { main, total, place } = await cashCheckoutOf(page, [CASES[0]])
  await expect(total).toHaveText("Total₹649")
  try {
    // The first press gives the bag its address, and the second gives it the same one again.
    for (const [amount, due] of [
      [750, "₹849"],
      [450, "₹549"],
    ] as const) {
      await operator.price(amount)
      await place.click()
      await expect(
        main.getByText(`Your total is now ${due}. Check it, then press Place order again.`)
      ).toBeVisible()
      await expect(total).toHaveText(`Total${due}`)
    }
    await place.click()
    await expectPageHeading(page, /^Order AK-\d+$/)
    await expect(page.getByRole("main").getByText("₹549").first()).toBeVisible()
  } finally {
    await operator.price(550)
  }
})

test("a piece that the operator took off the shop is refused at Place order in words that send the shopper to the bag, and the rest of the bag is ordered once it is out", async ({
  page,
}) => {
  const operator = await operatorOf(CASES[1].handle)
  const { main, total, place } = await cashCheckoutOf(page, CASES)
  await expect(total).toHaveText("Total₹1,199")
  try {
    await operator.status("draft")
    await place.click()
    await expect(
      main.getByText(
        "A piece in your bag is no longer available. Go back to your bag to take it out, then order the rest."
      )
    ).toBeVisible()

    await main.getByRole("link", { name: "Edit bag" }).click()
    await expectPageHeading(page, "Your bag")
    const { line } = bagLine(page, CASES[1].title)
    await expect(line).toContainText("No longer available.")
    await page.getByRole("button", { name: "Update my bag" }).click()
    await expect(line).toHaveCount(0)
    await page
      .getByRole("region", { name: "Order summary" })
      .getByRole("link", { name: "Checkout" })
      .click()

    await expectPageHeading(page, "Check out")
    await fillAddress(page)
    await main.getByRole("radio", { name: /^Cash on delivery/ }).check()
    await expect(total).toHaveText("Total₹649")
    await place.click()
    await expectPageHeading(page, /^Order AK-\d+$/)
  } finally {
    await operator.status("published")
  }
})

// The store's own cases for what a press on a bag line answers (ADR 0085), and for the toast after
// a removal (ADR 0086), which the old journey above doesn't read. The status region is the
// page's own, itself visually hidden; the toast's holds the toast's words. A role finds only the
// page shown, since a page Next keeps hidden in main holds a status region of its own.
const bagStatus = (page: Page) =>
  page.getByRole("main").getByRole("status").and(page.locator("p.sr-only"))

/** Opens the bag with the batch piece in it, once. */
async function openBagWithBatch(page: Page) {
  await openBatch(page)
  const drawer = await addToBag(page)
  await drawer.getByRole("link", { name: "View bag" }).click()
  await expectPageHeading(page, "Your bag")
}

test("a press on a bag line runs in place, a second press sends nothing, and the status region says the new quantity", async ({
  page,
}) => {
  await openBagWithBatch(page)
  const { line, plus, remove, quantity } = bagLine(page, BATCH.title)
  await expect(bagStatus(page)).toHaveText("")

  // The stall's answer is held until the running press has been seen.
  let posts = 0
  let answer = () => {}
  const held = new Promise<void>((resolve) => (answer = resolve))
  await page.route("**/bag", async (route) => {
    if (route.request().method() === "POST") {
      posts += 1
      await held
    }
    await route.fallback()
  })

  await plus.click()
  await expect(line.locator("form")).toHaveAttribute("aria-busy", "true")
  // The quantity asked for, in dust, and every button of the line turned off.
  await expect(quantity).toContainText("Quantity 2")
  await expect(plus).toHaveAttribute("aria-disabled", "true")
  await expect(remove).toHaveAttribute("aria-disabled", "true")
  // Pressed again while it runs: nothing is sent.
  await plus.click({ force: true })
  answer()

  await expect(bagStatus(page)).toHaveText("Quantity 2. Subtotal ₹1,900.")
  await expect(line.locator("form")).not.toHaveAttribute("aria-busy")
  await expect(line).toContainText("₹950 each")
  await expect(plus).toBeFocused()
  expect(posts).toBe(1)
  await page.unroute("**/bag")
  await expectAccessible(page)
})

test("a removal says which piece went in a toast whose Undo takes the focus, waits, and puts the line back", async ({
  page,
}) => {
  await openBagWithBatch(page)
  const { line, plus, remove } = bagLine(page, BATCH.title)

  // Remove: the line goes, and the toast says which piece went. Its Undo takes the focus the
  // vanished Remove held, and it waits for the shopper: still there after the six seconds a toast
  // without an action lasts. The page keeps its room, so the page's end scrolls clear of it.
  await remove.click()
  await expect(line).toHaveCount(0)
  const toast = toastOf(page)
  await expect(toast).toContainText(`Removed ${BATCH.title}.`)
  const undo = toast.getByRole("button", { name: "Undo" })
  await expect(undo).toBeFocused()
  // The words are the toast's polite region's, said once after the focused Undo.
  await expect(toast.getByRole("status")).toHaveText(`Removed ${BATCH.title}.`)
  await expect(bagStatus(page)).toHaveText("")
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your bag is empty")
  await expectAccessible(page)
  await expectPageEndClearOf(page, toast)
  await page.waitForTimeout(6_500)
  await expect(toast).toContainText(`Removed ${BATCH.title}.`)

  // Undo: the piece goes back with its quantity, through the add action; the line's Remove takes
  // the focus and the bag's new subtotal is announced.
  await undo.click()
  await expect(line).toHaveCount(1)
  await expect(toast).toHaveCount(0)
  await expect(remove).toBeFocused()
  await expect(bagStatus(page)).toHaveText("Added. Subtotal ₹950.")

  // A failure after Undo still fades in its six seconds: Undo's hold went with its own toast.
  await answerAsAfterADeploy(page)
  await plus.click()
  await expect(toast).toContainText(STALE)
  await page.mouse.move(0, 0)
  await expect(toast).toHaveCount(0, { timeout: 9_000 })
  await page.unroute("**/*")

  // Removed again and the toast closed: the focus goes to the page's heading.
  await remove.click()
  await expect(toast).toContainText(`Removed ${BATCH.title}.`)
  await toast.getByRole("button", { name: "Close" }).click()
  await expect(toast).toHaveCount(0)
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused()

  // The toast is for this visit: back at the piece and forward again, the bag says nothing.
  await page.goBack()
  await expect(buyRow(page).add).toBeVisible()
  await page.goForward()
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your bag is empty")
  await expect(toastOf(page)).toHaveCount(0)
})

test("with the page's scripts blocked, a bag line's plus and Remove post the form and the bag comes back", async ({
  page,
}) => {
  await page.route("**/_next/static/**/*.js*", (route) => route.abort())
  /** A press's plain post: the answer is a redirect to the bag, loaded afresh (ADR 0085). */
  const posted = async (press: () => Promise<void>) => {
    const [answer] = await Promise.all([
      page.waitForResponse((response) => response.request().method() === "POST"),
      page.waitForEvent("load"),
      press(),
    ])
    expect(answer.status()).toBe(303)
    await expect(page).toHaveURL(/\/bag$/)
  }

  await openBatch(page)
  await Promise.all([page.waitForEvent("load"), buyRow(page).add.click()])
  await page.goto("/bag")
  const { line, plus, remove, quantity } = bagLine(page, BATCH.title)
  await expect(quantity).toContainText("Quantity 1")
  await posted(() => plus.click())
  await expect(quantity).toContainText("Quantity 2")
  await posted(() => remove.click())
  await expect(line).toHaveCount(0)
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your bag is empty")
})

test("a changed bag says so once, and Update my bag fixes every line, after which Checkout is on", async ({
  page,
}) => {
  await fixAChangedBag(page, (state) =>
    page.getByRole("region", { name: "Order summary" }).getByRole(state, { name: "Checkout" })
  )
})

test.skip("slice 84: the quantity buttons and Remove work as plain submit buttons, with the page's scripts blocked", async ({
  page,
}) => {
  await page.route("**/_next/static/**/*.js*", (route) => route.abort())
  const posted = (press: () => Promise<void>) => Promise.all([page.waitForEvent("load"), press()])

  // The product page's quantity: a press posts the form, and the answer is
  // the next quantity.
  await openBatch(page)
  const choice = quantityChoice(page)
  await posted(() => choice.plus.click())
  await expect(choice.group.getByRole("status")).toHaveText("Quantity 2")
  await posted(() => buyRow(page).add.click())
  await expect(bagLink(page)).toHaveAccessibleName("Bag, 2 pieces")

  // The bag page's buttons, each a post of its line's form, answered with a
  // redirect back to the page (ADR-115).
  await page.goto("/bag")
  const { line, minus, plus, remove, quantity } = bagLine(page, BATCH.title)
  await expect(quantity).toContainText("Quantity 2")
  await posted(() => plus.click())
  await expect(quantity).toContainText("Quantity 3")
  await expect(summary(page)).toHaveText(["Subtotal₹2,850", "DeliveryFree", "Total₹2,850"])
  await posted(() => minus.click())
  await expect(quantity).toContainText("Quantity 2")
  await expect(bagLink(page)).toHaveAccessibleName("Bag, 2 pieces")

  // A plain post is answered with the bag page loaded afresh, which shows the
  // change itself; the confirmation is the hydrated page's.
  await posted(() => remove.click())
  await expect(line).toHaveCount(0)
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your bag is empty")
  await expect(bagLink(page)).toHaveAccessibleName("Bag")
})

// Enlarged text with a piece in the bag (WCAG 2.2 1.4.4; #291, ADR-197): the
// bag and the checkout keep every word inside its box at the default size
// and at 150 and 200 %, at 360, 390, 768, 1024 and 1440 px, with the folded
// summary open, the checkout before a PIN, then with its PIN answered,
// paying online with Razorpay's methods shown and then with cash on delivery
// and its security check. Each of the checkout's fields shows its whole
// value: the state's empty option "Choose state" before the PIN, the city
// and the state the PIN fills in after it (#304, ADR-199). From 1024 px the
// summary stands beside the lines and the form at the default size and goes
// under them once its four columns would leave it less than 16rem.
type EnlargedView = Readonly<{
  path: string
  /** The summary's region name, and what it stands beside from 1024 px. */
  summary: string
  beside: (page: Page) => Locator
  /** What the page needs once loaded, before its states. */
  prepare: (page: Page) => Promise<void>
  states: readonly Readonly<{ name: string; choose: (page: Page) => Promise<void> }>[]
  /** What the page checks beyond the overflow and the boxes' text. */
  expectFits: (page: Page) => Promise<void>
}>

const nothing = async () => {}

// The payment cards stay inside the form's column, which the fieldset, left
// as wide as its widest word, did not keep them in.
async function expectPaymentCardsInsideForm(page: Page) {
  const column = (await page.getByRole("main").locator("form").boundingBox())!
  const choices = page.getByRole("group", { name: "How would you like to pay?" })
  for (const card of await choices.locator(":scope > div").all()) {
    const box = (await card.boundingBox())!
    expect(box.x + box.width).toBeLessThanOrEqual(column.x + column.width + 0.5)
  }
}

const ENLARGED_VIEWS: readonly EnlargedView[] = [
  {
    path: "/bag",
    summary: "Order summary",
    beside: (page) => bagLine(page, BATCH.title).line,
    prepare: nothing,
    states: [{ name: "with a piece", choose: nothing }],
    expectFits: nothing,
  },
  {
    path: "/checkout",
    summary: "Your order",
    beside: (page) => page.getByRole("main").locator("form"),
    prepare: nothing,
    states: [
      {
        name: "before a PIN",
        choose: async (page) => {
          await expect(
            page.getByLabel("State", { exact: true }).locator("option:checked")
          ).toHaveText("Choose state")
        },
      },
      {
        // The delivery panel shows, cash on delivery is offered and the city
        // and the state fill in once the PIN is answered.
        name: "paying online",
        choose: async (page) => {
          await page.getByLabel("PIN code").fill("700029")
          await expect(page.getByLabel("State", { exact: true })).toHaveValue("in-wb")
          await expect(page.getByLabel("City or district")).toHaveValue("Kolkata")
          await expect(
            page.getByRole("main").getByText("Standard delivery", { exact: true })
          ).toBeVisible()
          await page.getByRole("radio", { name: "Pay online" }).check()
          await expect(
            page.getByRole("main").getByText("Netbanking", { exact: true })
          ).toBeVisible()
        },
      },
      {
        name: "with cash on delivery",
        choose: async (page) => {
          await page.getByRole("radio", { name: "Cash on delivery" }).check()
          await expect(page.getByRole("main").getByText("Security check complete")).toBeVisible()
        },
      },
    ],
    expectFits: async (page) => {
      await expectPaymentCardsInsideForm(page)
      await expectFieldValuesWhole(page)
    },
  },
]

test.skip("slice 57: at the default size and with the text enlarged, the bag and the checkout keep their words inside their boxes and their fields", async ({
  page,
}) => {
  await installCheckoutFakes(page.context(), "dismiss")
  await openBatch(page)
  await addToBag(page)
  const main = page.getByRole("main")
  for (const width of [360, 390, 768, 1024, 1440]) {
    for (const view of ENLARGED_VIEWS) {
      await page.setViewportSize({ width, height: 800 })
      await page.goto(view.path)
      await waitForStreamedSections(page)
      await view.prepare(page)
      await main.evaluate((element) => {
        for (const disclosure of element.querySelectorAll("details")) disclosure.open = true
      })
      for (const state of view.states) {
        await state.choose(page)
        for (const percent of [100, 150, 200]) {
          await test.step(`${view.path} ${state.name} at ${width} px and ${percent} %`, async () => {
            await enlargeText(page, percent)
            await expectNoOverflow(page)
            await expectTextInsideBoxes(page)
            await view.expectFits(page)
            if (width !== 1024) return
            const start = (await view.beside(page).boundingBox())!
            const end = (await main.getByRole("region", { name: view.summary }).boundingBox())!
            if (percent === 100) expect(end.x).toBeGreaterThan(start.x + start.width)
            else expect(end.y).toBeGreaterThan(start.y + start.height)
          })
        }
      }
    }
  }
})

// The header's pinned row on the desktop (WCAG 2.2 2.4.11; ADR-253): a
// keyboard walk down and back up the bag and the checkout leaves no control
// entirely behind the row, at the default size and with the text enlarged,
// where the row stays pinned at 150 % and scrolls with the page at 200 %.
// The phone's walks below read the row beside the buy bar. Pay warms
// Razorpay's script when it takes the focus, which the walk answers with
// nothing.
test.skip("slice 57: on the desktop, no focused control is entirely behind the pinned row on the bag or the checkout", async ({
  page,
}) => {
  await page.route("https://checkout.razorpay.com/**", (route) => route.abort())
  await openBatch(page)
  await addToBag(page)
  for (const path of ["/bag", "/checkout"]) {
    for (const percent of [100, 150, 200]) {
      await test.step(`${path} at ${percent} %`, async () => {
        await page.goto(path)
        await waitForStreamedSections(page)
        await enlargeText(page, percent)
        await expectFocusNeverBehindBar(page)
      })
    }
  }
})

test.describe("on a phone", () => {
  test.use({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true })

  test("Add to bag opens a bottom sheet with its grabber at 360 px, and Keep browsing closes it", async ({
    page,
  }) => {
    await openBasket(page)
    const drawer = await addToBag(page)

    await expect(drawer.getByRole("heading", { level: 2, name: "Added to your bag" })).toBeFocused()
    await expect(drawer.getByRole("status")).toHaveText("Added. Subtotal ₹1,250.")
    // A sheet risen from the foot of the screen, its full width, the grabber a cue at its top.
    const box = (await drawer.boundingBox())!
    expect(box.width).toBe(360)
    expect(box.x).toBe(0)
    expect(box.y + box.height).toBeCloseTo(740, 0)
    expect(box.height).toBeLessThan(740)
    await expect(drawer.locator("[data-slot=sheet-grabber]")).toBeVisible()
    await expect(drawer.locator("[data-slot=sheet-grabber]")).toHaveAttribute("aria-hidden", "true")
    // One line carries both notes under the subtotal.
    await expect(
      drawer.getByText(
        "Add ₹250 more for free delivery. Cash on delivery is available for this bag."
      )
    ).toBeVisible()
    await expect(drawer.getByRole("link", { name: "Checkout" })).toBeInViewport()
    await expect(drawer.getByRole("link", { name: "View bag" })).toBeInViewport()
    await expect(drawer.getByRole("button", { name: "Keep browsing" })).toBeInViewport()
    await expectAccessible(page)
    await expectNoOverflow(page)

    await drawer.getByRole("button", { name: "Keep browsing" }).click()
    await expect(drawer).toBeHidden()
    // The bag holds the last piece: the buy row and the phone's buy bar both read View bag.
    await expect(buyRow(page).viewBag).toHaveCount(2)
    await expect(
      page.locator('[data-buy-bar="piece"]').getByRole("link", { name: "View bag" })
    ).toBeVisible()
    // On a phone too the header shows the count alone, named in full.
    await expect(bagLink(page)).toHaveAccessibleName("Bag, 1 piece")
    await expect(bagLink(page)).toHaveText("1", { useInnerText: true })
  })

  // The store's own case for the bag's bar until slice 70's Legal links let the old one run (ADR 0081):
  // the total over Checkout at the foot, its room kept, and the summary's Checkout giving way.
  test("the bag's buy bar pins the total over Checkout to the foot, and the summary's own gives way", async ({
    page,
  }) => {
    await openBasket(page)
    const drawer = await addToBag(page)
    await drawer.getByRole("link", { name: "View bag" }).click()
    await expectPageHeading(page, "Your bag")

    // ₹1,250 and Medusa's ₹99 for delivery, short of the ₹1,500 it is free from.
    const summary = page.getByRole("region", { name: "Order summary" })
    await expect(summary).toContainText("Add ₹250 more for free delivery.")
    const bar = page.locator('[data-buy-bar="total"]')
    await expect(bar.locator("dl")).toHaveText("Total₹1,349")
    const box = (await bar.boundingBox())!
    expect(box.y + box.height).toBeCloseTo(740, 0)
    await expectBarReserved(page, bar, 108)
    await expect(summary.getByRole("link", { name: "Checkout" })).toBeHidden()
    await expect(page.getByRole("main").getByRole("link", { name: "Keep browsing" })).toHaveCount(1)
    await expectAccessible(page)
    await expectNoOverflow(page)

    await bar.getByRole("link", { name: "Checkout" }).click()
    await expect(page).toHaveURL(/\/checkout$/)
    await expect(page.getByRole("heading", { level: 1, name: "Check out" })).toBeVisible()
  })

  test.skip("slice 70: the buy bar pins the total and Checkout to the foot and reaches checkout, with and without the page's scripts", async ({
    page,
    context,
  }) => {
    await openBasket(page)
    await addToBag(page)
    await openBatch(page)
    const drawer = await addToBag(page)
    await drawer.getByRole("link", { name: "View bag" }).click()
    await expectPageHeading(page, "Your bag")

    // The bar at the screen's foot: the total row over Checkout (05 §7.31).
    const bar = page.locator('[data-buy-bar="total"]')
    await expect(bar).toBeVisible()
    await expect(bar.locator("dl")).toHaveText("Total₹2,200")
    const box = (await bar.boundingBox())!
    expect(box.y + box.height).toBeCloseTo(740, 0)
    await expectBarReserved(page, bar, 108)
    // The summary's own Checkout gives way to the bar's, and Keep browsing
    // follows the summary.
    await expect(
      page.getByRole("region", { name: "Order summary" }).getByRole("link", { name: "Checkout" })
    ).toBeHidden()
    await expect(page.getByRole("main").getByRole("link", { name: "Keep browsing" })).toHaveCount(1)
    await expectAccessible(page)
    await expectNoOverflow(page)

    // A removal's toast stands 16 px above the bar, inside the screen.
    await bagLine(page, "Bird Motif Lidded Basket").remove.click()
    const toast = toastOf(page)
    await expect(toast).toBeVisible()
    // It rises 8 px as it fades in: measured once it has come to rest.
    await toastAtRest(toast)
    await expect(toast).toBeInViewport()
    const raised = (await toast.boundingBox())!
    const barTop = (await bar.boundingBox())!.y
    expect(barTop - (raised.y + raised.height)).toBeCloseTo(16, 0)
    await expectNoOverflow(page)
    await expectPageEndClearOf(page, toast)
    // The bar comes after the toast's room, so at the page's end it still meets the screen's foot (ADR-195).
    const ended = (await bar.boundingBox())!
    expect(ended.y + ended.height).toBeCloseTo(740, 0)

    // Closed, it fades out over the room it keeps, so nothing moves while it
    // fades; once it has gone, the body gives the room back, and the bar
    // keeps its own after the body's end. Close is pressed in the page, so
    // the padding is read inside the 200 ms fade.
    const fade = await toast.evaluate(async (node) => {
      const room = () => getComputedStyle(document.body).paddingBottom
      const showing = room()
      node.querySelector<HTMLButtonElement>("button[aria-label='Close message']")!.click()
      await new Promise(requestAnimationFrame)
      return { leaving: node.hasAttribute("data-leaving"), showing, fading: room() }
    })
    expect(fade.leaving).toBe(true)
    expect(fade.fading).toBe(fade.showing)
    await expect(toast).toHaveCount(0)
    // The room is the slip's height and its 16 px gap over the bar (ADR-219).
    expect(parseFloat(fade.showing)).toBeCloseTo(raised.height + 16, 1)
    await expectBarReserved(page, bar, 108)

    await bar.getByRole("link", { name: "Checkout" }).click()
    await expect(page).toHaveURL(/\/checkout$/)
    await expect(page.getByRole("heading", { level: 1, name: "Check out" })).toBeVisible()

    // Without the page's scripts the bar's Checkout is a plain link.
    const plain = await context.newPage()
    await plain.route("**/_next/static/**/*.js*", (route) => route.abort())
    await plain.goto("/bag")
    await Promise.all([
      plain.waitForEvent("load"),
      plain.locator('[data-buy-bar="total"]').getByRole("link", { name: "Checkout" }).click(),
    ])
    await expect(plain).toHaveURL(/\/checkout$/)
  })

  // The store's own case for the toast over the bar and its room (ADR 0086), until the two old
  // cases above and below, which read the footer's Legal links, run with slice 70.
  test("a removal's toast stands 16 px over the bar, keeps its room while it fades, and with the text enlarged leaves no focused control behind it", async ({
    page,
  }) => {
    const basket = "Bird Motif Lidded Basket"
    await openBasket(page)
    await addToBag(page)
    await openBatch(page)
    const drawer = await addToBag(page)
    await drawer.getByRole("link", { name: "View bag" }).click()
    await expectPageHeading(page, "Your bag")
    const bar = page.locator('[data-buy-bar="total"]')
    const toast = toastOf(page)

    // A removal's toast stands 16 px above the bar, inside the screen, and the page's end
    // scrolls clear of it; the bar still meets the screen's foot there.
    await bagLine(page, basket).remove.click()
    await toastAtRest(toast)
    await expect(toast).toBeInViewport()
    const raised = (await toast.boundingBox())!
    expect((await bar.boundingBox())!.y - (raised.y + raised.height)).toBeCloseTo(16, 0)
    await expectNoOverflow(page)
    await expectPageEndClearOf(page, toast)
    const ended = (await bar.boundingBox())!
    expect(ended.y + ended.height).toBeCloseTo(740, 0)

    // Closed, it fades out over the room it keeps, so nothing moves while it fades; once it has
    // gone, the body gives the room back. The room is the slip's height and its 16 px gap.
    const fade = await toast.evaluate(async (node) => {
      const room = () => getComputedStyle(document.body).paddingBottom
      const showing = room()
      node.querySelector<HTMLButtonElement>("button[aria-label='Close message']")!.click()
      await new Promise(requestAnimationFrame)
      return { leaving: node.hasAttribute("data-leaving"), showing, fading: room() }
    })
    expect(fade.leaving).toBe(true)
    expect(fade.fading).toBe(fade.showing)
    await expect(toast).toHaveCount(0)
    expect(parseFloat(fade.showing)).toBeCloseTo(raised.height + 16, 1)
    await expectBarReserved(page, bar, 108)

    // At 200 % the slip wraps, and its room grows with it: with the basket back in the bag, a
    // keyboard walk leaves no control entirely behind the toast over the bar, and the page's end
    // still scrolls clear of it.
    await openBasket(page)
    await addToBag(page)
    await page.goto("/bag")
    await waitForStreamedSections(page)
    await enlargeText(page, 200)
    await bagLine(page, basket).remove.click()
    await expect(toast).toContainText(`Removed ${basket}.`)
    await toastAtRest(toast)
    const slip = (await toast.boundingBox())!
    expect((await bar.boundingBox())!.y).toBeGreaterThanOrEqual(slip.y + slip.height)
    await expectFocusNeverBehindBar(page, toast)
    await expectPageEndClearOf(page, toast, { whole: false })
    await toast.getByRole("button", { name: "Undo" }).click()
    await expect(bagLine(page, basket).remove).toBeFocused()
  })

  test("a changed bag says so once at 360 px, and Update my bag turns the buy bar's Checkout on", async ({
    page,
  }) => {
    await fixAChangedBag(page, (state) =>
      page.locator('[data-buy-bar="total"]').getByRole(state, { name: "Checkout" })
    )
  })

  test("the empty bag shows its chalk aside over its one heading and the four newest pieces at 360 px", async ({
    page,
  }) => {
    await page.goto("/bag")
    const main = page.getByRole("main")
    await expect(main.getByRole("heading", { level: 1 })).toHaveText("Your bag is empty")
    await expect(main.getByText("Thaila khaali hai")).toBeVisible()
    await expect(main.getByRole("region", { name: "Good to know" })).toHaveCount(0)
    // The four newest pieces, two across. The fifth shows from 1,024 px (ADR 0181).
    const justIn = main.getByRole("region", { name: "Just in at the stall" })
    await expect(justIn.getByRole("heading", { level: 3 })).toHaveCount(4)
    await expectCardsPerRow(justIn.getByRole("article"), 2)
    await expect(page.locator("[data-buy-bar]")).toHaveCount(0)
    await expectAccessible(page)
    await expectNoOverflow(page)
  })

  test("the bag page and the quantity choice fit 360 px, with nothing overflowing", async ({
    page,
  }) => {
    await openBatch(page)
    await expect(bagLink(page)).toHaveText("", { useInnerText: true })
    await quantityChoice(page).plus.click()
    await expectAccessible(page)
    await expectNoOverflow(page)
    const drawer = await addToBag(page)
    await drawer.getByRole("link", { name: "View bag" }).click()

    await expectPageHeading(page, "Your bag")
    const { quantity, plus } = bagLine(page, BATCH.title)
    await expect(quantity).toContainText("Quantity 2")
    await expect(bagLink(page)).toHaveText("2", { useInnerText: true })
    for (const button of await page.getByRole("main").getByRole("button").all()) {
      const box = await button.boundingBox()
      expect(box?.height).toBeGreaterThanOrEqual(44)
    }
    await expectAccessible(page)
    await expectNoOverflow(page)

    await plus.click()
    await expect(quantity).toContainText("Quantity 3")
    await expect(bagLink(page)).toHaveText("3", { useInnerText: true })
    await expectNoOverflow(page)
  })

  // Enlarged text (DESIGN.md, Bag line): a line gives way inside the screen, its amount going under
  // its name, at the right.
  test("with the text enlarged, a bag line keeps its words and its stepper inside the screen", async ({
    page,
  }) => {
    await openBatch(page)
    await quantityChoice(page).plus.click()
    await addToBag(page)
    await page.goto("/bag")
    const list = page.getByRole("main").getByRole("list").first()
    await expect(bagLine(page, BATCH.title).quantity).toContainText("Quantity 2")
    for (const percent of [150, 200]) {
      await test.step(`at ${percent} %`, async () => {
        await enlargeText(page, percent)
        const box = (await list.boundingBox())!
        expect(box.x + box.width).toBeLessThanOrEqual(360)
        expect(await list.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0)
        await expectTextInsideBoxes(page, list)
      })
    }
  })

  // Enlarged text (WCAG 2.2 1.4.4 and 2.4.11; ADR-195, #296): the bag's and
  // the checkout's bars grow with their words and take their own room, so
  // each page's end scrolls clear of the bar at any size and a keyboard walk
  // leaves no control entirely behind it, nor behind the header's pinned row
  // at the top, at the default size too (ADR-253). Pay warms Razorpay's
  // script when it takes the focus, which the walk answers with nothing.
  test.skip("slice 57: at the default size and with the text enlarged, no focused control is entirely behind the pinned row or the bag's or the checkout's bar, and each page's end scrolls clear of the bar", async ({
    page,
  }) => {
    await page.route("https://checkout.razorpay.com/**", (route) => route.abort())
    await openBatch(page)
    const drawer = await addToBag(page)
    await drawer.getByRole("link", { name: "View bag" }).click()
    await expectPageHeading(page, "Your bag")
    for (const path of ["/bag", "/checkout"]) {
      for (const percent of [100, 150, 200]) {
        await test.step(`${path} at ${percent} %`, async () => {
          await page.goto(path)
          await waitForStreamedSections(page)
          await enlargeText(page, percent)
          const bar = page.locator('[data-buy-bar="total"]')
          await expect(bar).toBeVisible()
          await expectFocusNeverBehindBar(page, bar)
          await expectPageEndClearOfBar(page, bar)
        })
      }
    }
  })

  // The toast's room with the text enlarged (WCAG 2.2 2.4.11 under 1.4.4,
  // #302): the slip's words wrap past a one-line room, so the toast measures
  // its slip and keeps the slip's height and its gap as the room. With a
  // removal's toast showing, a keyboard walk through the bag leaves no
  // control entirely behind it, and the page's end scrolls clear of it.
  test.skip("slice 70: with the text enlarged, no focused control is entirely behind the toast, and the page's end scrolls clear of it", async ({
    page,
  }) => {
    const basket = "Bird Motif Lidded Basket"
    await openBasket(page)
    await addToBag(page)
    await openBatch(page)
    const drawer = await addToBag(page)
    await drawer.getByRole("link", { name: "View bag" }).click()
    await expectPageHeading(page, "Your bag")
    const toast = toastOf(page)
    for (const width of [360, 390]) {
      for (const percent of [150, 175, 200]) {
        await test.step(`${width} px at ${percent} %`, async () => {
          await page.setViewportSize({ width, height: 740 })
          await page.goto("/bag")
          await waitForStreamedSections(page)
          await enlargeText(page, percent)

          await bagLine(page, basket).remove.click()
          await expect(toast).toContainText(`Removed ${basket}.`)
          await toastAtRest(toast)
          // It stands over the bar, whose controls the walk leaves to the bar's own.
          const slip = (await toast.boundingBox())!
          const bar = page.locator('[data-buy-bar="total"]')
          expect((await bar.boundingBox())!.y).toBeGreaterThanOrEqual(slip.y + slip.height)
          await expectFocusNeverBehindBar(page, toast)
          // At 150 % the screen above the toast still holds the row and the line whole.
          await expectPageEndClearOf(page, toast, { whole: percent === 150 })
          await toast.getByRole("button", { name: "Undo" }).click()
          await expect(bagLine(page, basket).remove).toBeFocused()
          await expect(toast).toHaveCount(0)
        })
      }
    }
  })

  // The toast with the text enlarged (WCAG 2.2 1.4.4, #297): a removal's,
  // with Undo, and a failure's, with Close alone, keep their words and their
  // buttons inside the slip and the screen on a phone and at 768 px, and at
  // the default size the slip is one row, as 05 §7.8 draws it. The longest
  // name in the bag is the one removed; Undo puts it back for the next size.
  test("with the text enlarged, the toast keeps its words and its buttons inside its slip", async ({
    page,
  }) => {
    const basket = "Bird Motif Lidded Basket"
    await openBasket(page)
    await addToBag(page)
    await openBatch(page)
    const drawer = await addToBag(page)
    await drawer.getByRole("link", { name: "View bag" }).click()
    await expectPageHeading(page, "Your bag")
    const toast = toastOf(page)
    // At the default size, one row: the toast's buttons beside its message.
    const expectOneRow = async (buttons: readonly string[]) => {
      const message = (await toast.getByRole("status").boundingBox())!
      for (const name of buttons) {
        const button = (await toast.getByRole("button", { name }).boundingBox())!
        expect(button.x).toBeGreaterThan(message.x + message.width)
        expect(button.y).toBeLessThan(message.y + message.height)
      }
    }
    for (const width of [360, 390, 768]) {
      for (const percent of [100, 150, 200]) {
        await test.step(`${width} px at ${percent} %`, async () => {
          await page.setViewportSize({ width, height: 740 })
          await page.goto("/bag")
          await waitForStreamedSections(page)
          await enlargeText(page, percent)

          await bagLine(page, basket).remove.click()
          await expect(toast).toContainText(`Removed ${basket}.`)
          await expectToastInside(toast)
          if (percent === 100) await expectOneRow(["Undo", "Close"])
          await toast.getByRole("button", { name: "Undo" }).click()
          await expect(bagLine(page, basket).remove).toBeFocused()
          await expect(toast).toHaveCount(0)

          await answerAsAfterADeploy(page)
          await bagLine(page, BATCH.title).plus.click()
          await expect(toast).toContainText(STALE)
          await expectToastInside(toast)
          if (percent === 100) await expectOneRow(["Close"])
          await page.unroute("**/*")
        })
      }
    }
  })

  test("offline, Add to bag and the delivery check keep the piece's page and the PIN, each notice focused, and work once back online", async ({
    page,
    context,
  }) => {
    await openBatch(page)
    const main = page.getByRole("main")
    const barAdd = page
      .locator(':is([data-buy-bar="piece"], [data-buy-bar="piece-line"])')
      .getByRole("button", { name: /^Add to bag, ₹/ })
    // An add online first, so the drawer's code is in the page before the
    // connection drops (lib/on-demand.ts), as it is after any first add.
    await barAdd.click()
    const drawer = addedDrawer(page)
    await expect(drawer).toBeVisible()
    await drawer.getByRole("button", { name: "Keep browsing" }).click()
    await expect(drawer).toBeHidden()
    await expect(bagLink(page)).toHaveAccessibleName("Bag, 1 piece")

    await context.setOffline(true)
    try {
      // The bar's press answers under the buy row, which the focus brings
      // into view, and the piece's page stays.
      await barAdd.click()
      const added = main.locator('[data-slot="notice"]').filter({ hasText: UNANSWERED })
      await expect(added).toContainText(CHECK_CONNECTION)
      await expect(added).toBeFocused()
      await expect(added).toBeInViewport()
      await expect(page.getByText("Something went wrong")).toHaveCount(0)
      await expect(page.getByRole("dialog")).toHaveCount(0)
      await expect(buyRow(page).add).toBeVisible()

      const pin = main.getByLabel("PIN code")
      await pin.fill("700029")
      await main.getByRole("button", { name: "Check" }).click()
      const checked = main.locator('p[id$="-answer"]').filter({ hasText: UNANSWERED })
      await expect(checked).toContainText(CHECK_CONNECTION)
      await expect(checked).toBeFocused()
      await expect(pin).toHaveValue("700029")
      await expectAccessible(page)
      await expectNoOverflow(page)
    } finally {
      await context.setOffline(false)
    }

    // Back online, each press works as it would have. The header counts the
    // bag once the drawer, which hides the page behind it, has closed.
    await barAdd.click()
    await expect(drawer).toBeVisible()
    await drawer.getByRole("button", { name: "Keep browsing" }).click()
    await expect(drawer).toBeHidden()
    await expect(bagLink(page)).toHaveAccessibleName("Bag, 2 pieces")
    await main.getByRole("button", { name: "Check" }).click()
    await expect(main.getByText(/^Reaches 700029 by \p{L}+ \d{1,2}\s\p{L}+\./u)).toBeVisible()
  })

  test("offline, a bag line's press keeps the line with its notice focused, a removal's Undo stays offered, and both work once back online", async ({
    page,
    context,
  }) => {
    await openBatch(page)
    const drawer = await addToBag(page)
    await drawer.getByRole("link", { name: "View bag" }).click()
    await expectPageHeading(page, "Your bag")
    const { line, plus, remove, quantity } = bagLine(page, BATCH.title)
    const toast = toastOf(page)

    await context.setOffline(true)
    try {
      await plus.click()
      const notice = line.locator('[data-slot="notice"]')
      await expect(notice).toContainText(UNANSWERED)
      await expect(notice).toContainText(CHECK_CONNECTION)
      await expect(notice).toBeFocused()
      await expect(quantity).toContainText("Quantity 1")
      // The toast says it too, and is not its only copy.
      await expect(toast).toContainText(UNANSWERED)
      await expect(page.getByText("Something went wrong")).toHaveCount(0)
      await expectAccessible(page)
      await expectNoOverflow(page)
    } finally {
      await context.setOffline(false)
    }
    await plus.click()
    await expect(quantity).toContainText("Quantity 2")
    await expect(line.locator('[data-slot="notice"]')).toHaveCount(0)

    // Undo offline: the piece may still be out of the bag, so the toast keeps its Undo.
    await remove.click()
    await expect(line).toHaveCount(0)
    const undo = toast.getByRole("button", { name: "Undo" })
    await expect(undo).toBeFocused()
    await context.setOffline(true)
    try {
      await undo.click()
      await expect(toast).toContainText(UNANSWERED)
      await expect(toast).toContainText(CHECK_CONNECTION)
      await expect(undo).toBeVisible()
      await expect(undo).toBeFocused()
      await expect(line).toHaveCount(0)
      await expect(page.getByText("Something went wrong")).toHaveCount(0)
      await expectAccessible(page)
    } finally {
      await context.setOffline(false)
    }
    await undo.click()
    await expect(line).toHaveCount(1)
    await expect(quantity).toContainText("Quantity 2")
    await expect(toast).toHaveCount(0)
  })
})
