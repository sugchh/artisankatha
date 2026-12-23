import { expect, request as newRequest, test, type Locator, type Page } from "@playwright/test"

import { adminApi } from "../admin-api"
import { saveAbout } from "../stack/about"
import { BACKEND } from "../stack/addresses"
import { expectAccessible, expectBrandCard, expectNoOverflow, expectPageHeading } from "./checks"

// Help, the policies, About and the footer, at 1,280 and 360 px (ADR 0125): the old store's
// information.spec.ts. Every page passes axe, keeps inside the screen and has the brand card for
// its social card. Privacy's lines wait for its page (slice 78). The seller is SPECTRA, under
// Nanritam, and About says who runs the stall, by the owner's answers of 15 December 2026. About's
// words are the operator's (ADR 0175): its case saves the release's own, with six photographs, and
// admin/about.spec.ts changes them.

const POLICIES = [
  ["/policies/delivery-and-returns", "Delivery and returns"],
  ["/policies/cash-on-delivery", "Cash on delivery"],
  ["/policies/terms", "Terms of sale"],
  ["/policies/grievance", "Grievance redressal"],
] as const

/** The policy menu a width shows: the side menu from 1024 px, the disclosure below. */
function policyMenu(page: Page): Locator {
  return page.getByRole("navigation", { name: "Policies" }).filter({ visible: true })
}

async function expectPageChecks(page: Page) {
  await expectBrandCard(page)
  await expectNoOverflow(page)
  await expectAccessible(page)
}

test("Help offers the channels, answers its questions and names the grievance officer", async ({
  page,
}) => {
  await page.goto("/help")
  const main = page.getByRole("main")
  await expectPageHeading(page, "Help and contact")
  await expect(main.getByText("Poochhiye ji!")).toHaveAttribute("lang", "hi-Latn")
  // The hours in one line under the lead, as the board draws them.
  await expect(
    main.getByText(/^We answer from \d{1,2} [ap]m to \d{1,2} [ap]m IST, every day\.$/)
  ).toBeVisible()
  await expect(main.getByText("Support hours", { exact: true })).toHaveCount(0)

  // The three channels under "Ways to reach us", each a link of its kind, and no form to fill in.
  const channels = main.getByRole("region", { name: "Ways to reach us" })
  await expect(channels.getByRole("heading", { level: 2, name: "Ways to reach us" })).toBeVisible()
  await expect(channels.getByRole("link", { name: "WhatsApp us" })).toHaveAttribute(
    "href",
    /^https:\/\/wa\.me\/\d*$/
  )
  await expect(main.getByRole("link", { name: "Email us" })).toHaveAttribute("href", /^mailto:/)
  await expect(main.getByRole("link", { name: "Call us" })).toHaveAttribute("href", /^tel:/)
  await expect(main.locator("form, textarea")).toHaveCount(0)

  // One set of questions under "Common questions", "Where's my order?" first and open.
  await expect(
    main.getByRole("region", { name: "Common questions" }).locator("details[id]").first()
  ).toHaveAttribute("id", "wheres-my-order")
  const questions = main.locator("details[id]")
  await expect(questions).toHaveCount(7)
  const first = page.locator("#wheres-my-order")
  await expect(first).toHaveAttribute("open", "")
  await expect(first.getByText(/The link works for 7 days/)).toBeVisible()
  const cost = page.locator("#what-does-delivery-cost")
  const costQuestion = cost.locator("summary")
  await expect(cost.getByText("₹99 on bags under ₹1,500")).toBeHidden()
  // Scrolled so the question stands 200 px from the screen's top, the open answer above it.
  const top = () => costQuestion.evaluate((summary) => summary.getBoundingClientRect().top)
  await costQuestion.evaluate((summary) =>
    window.scrollBy({ top: summary.getBoundingClientRect().top - 200, behavior: "instant" })
  )
  const before = await top()
  await costQuestion.click()
  await expect(cost.getByText(/₹99 on bags under ₹1,500, and nothing from ₹1,500 up/)).toBeVisible()
  // One answer at a time: opening this one closed the first, and the question pressed stays where
  // the finger left it as the answer above it goes. A second press closes it too.
  await expect(first).not.toHaveAttribute("open")
  await expect(first.getByText(/The link works for 7 days/)).toBeHidden()
  await expect.poll(async () => Math.abs((await top()) - before)).toBeLessThan(1)
  await costQuestion.click()
  await expect(page.locator("details[id][open]")).toHaveCount(0)

  const grievance = main.getByRole("region", { name: "Grievance officer" })
  await expect(grievance.getByText(/acknowledge a complaint within 48 hours/)).toBeVisible()
  await expect(grievance.getByRole("link", { name: "Grievance redressal policy" })).toHaveAttribute(
    "href",
    "/policies/grievance"
  )
  const seller = main.getByRole("region", { name: "Who you're buying from" })
  await expect(seller).toContainText("SPECTRA, under Nanritam")
  await expect(seller).toContainText("19ACZFS8610F1ZG")
  await expectPageChecks(page)
})

test("the footer's Where's my order? lands on its answer", async ({ page }) => {
  await page.goto("/help#wheres-my-order")
  await expect(page.locator("#wheres-my-order")).toBeInViewport()
})

for (const [path, title] of POLICIES) {
  test(`${title} reads as a policy: its trail, its menu, its day, and no chalk aside`, async ({
    page,
    isMobile,
  }) => {
    await page.goto(path)
    const main = page.getByRole("main")
    await expectPageHeading(page, title)
    await expect(main.getByText(/^Last updated \d{1,2}\s\p{L}+ \d{4}$/u)).toBeVisible()
    await expect(main.locator('[lang="hi-Latn"]')).toHaveCount(0)
    const breadcrumb = main.getByRole("navigation", { name: "Breadcrumb" })
    await expect(
      breadcrumb.getByRole("link", { name: isMobile ? "Back to Help" : "Help", exact: true })
    ).toHaveAttribute("href", "/help")
    // The h1 names the policy, so the trail ends at Help.
    await expect(breadcrumb.getByText(title, { exact: true })).toHaveCount(0)

    const menu = policyMenu(page)
    await expect(menu).toHaveCount(1)
    if (isMobile) await menu.locator("summary").click()
    await expect(menu.getByRole("link", { name: title })).toHaveAttribute("aria-current", "page")
    await expect(menu.getByRole("list").getByRole("link")).toHaveText([
      "Delivery and returns",
      "Cash on delivery",
      "Terms of sale",
      "Grievance redressal",
    ])
    await expectPageChecks(page)
  })
}

test("Delivery and returns has a section for each part, with the record's fees and what can come back", async ({
  page,
}) => {
  await page.goto("/policies/delivery-and-returns#returns")
  const main = page.getByRole("main")
  for (const [anchor, heading] of [
    ["delivery", "Delivery"],
    ["when-your-parcel-leaves", "When your parcel leaves"],
    ["cancelling-an-order", "Cancelling an order"],
    ["returns", "Returns"],
    ["refunds", "Refunds"],
  ] as const) {
    await expect(main.locator(`h2#${anchor}`)).toHaveText(heading)
  }
  await expect(main.locator("h2#returns")).toBeInViewport()
  const fees = main.locator("dl").first()
  await expect(fees.getByRole("definition")).toHaveText(["₹99", "Free", "No extra fee"])
  await expect(main.getByText("Not returnable:", { exact: false })).toHaveCount(1)
  await expect(main.getByText(/within 7 days of delivery/).first()).toBeVisible()
})

test("the policy menu moves between the policies", async ({ page, isMobile }) => {
  await page.goto("/policies/delivery-and-returns")
  const menu = policyMenu(page)
  if (isMobile) await menu.locator("summary").click()
  await menu.getByRole("link", { name: "Cash on delivery" }).click()
  await expect(page).toHaveURL("/policies/cash-on-delivery")
  await expectPageHeading(page, "Cash on delivery")
})

test("the terms state the 18+ rule and that an order needs an account", async ({ page }) => {
  await page.goto("/policies/terms")
  const main = page.getByRole("main")
  await expect(main.getByText(/You must be 18 or over to order/)).toBeVisible()
  await expect(main.getByText(/You need an account to order/)).toBeVisible()
})

test("About greets the shopper, says how pieces are photographed, and leads on to what's new", async ({
  page,
  isMobile,
}) => {
  const backend = await newRequest.newContext({ baseURL: BACKEND })
  await saveAbout(await adminApi(backend))
  await backend.dispose()
  await page.goto("/about")
  const main = page.getByRole("main")
  await expectPageHeading(page, "About the stall")
  // The operator may greet in any language, so the greeting has no language mark (ADR 0175).
  await expect(main.getByText("Namaskar!")).toBeVisible()
  await expect(main.getByText("Namaskar!")).not.toHaveAttribute("lang")
  await expect(main.getByRole("region", { name: "Who runs the stall" })).toContainText(
    "SPECTRA, under Nanritam, sells you the pieces and writes your invoice."
  )

  // About asks the catalogue for nothing, so it has no crafts and no count of pieces.
  await expect(main.getByRole("region", { name: "What we sell" })).toHaveCount(0)
  // At 700 px the opening's words stand over its photographs, the button last (ADR 0175): beside them
  // from 1,024 px alone. admin/about-design.spec.ts reads the opening at each width it is drawn at.
  if (!isMobile) {
    await page.setViewportSize({ width: 700, height: 900 })
    const button = await main.getByRole("link", { name: "See what's new" }).first().boundingBox()
    const photograph = await main.getByRole("img").first().boundingBox()
    expect(button!.y + button!.height).toBeLessThan(photograph!.y)
    await page.setViewportSize({ width: 1280, height: 800 })
  }

  // The statements are confirmed, so every stack shows them, each
  // without its source, which stays with the words. About
  // says "Photographed as it is" in full, and has no photographs section of
  // its own.
  await expect(main.getByRole("region", { name: "How pieces are photographed" })).toHaveCount(0)
  const stall = main.getByRole("region", { name: "How the stall works" })
  await expect(stall).toBeVisible()
  await expect(stall.getByRole("heading", { level: 3 })).toHaveCount(3)
  await expect(stall.getByText(/^Source/)).toHaveCount(0)
  await expect(
    stall.getByText(
      "We take every photograph ourselves. A one-of-a-kind piece is shown itself, and a small-batch piece shows its batch, as its page says. Nothing is computer-generated or from a stock library."
    )
  ).toBeVisible()

  // One button under the opening's lead, and one at the page's end, both to the newest pieces.
  const close = main.getByRole("region", { name: "Come and look around" })
  await expect(close.getByText("Every piece in the stall, newest first.")).toBeVisible()
  await expect(close.getByRole("link", { name: "See what's new" })).toHaveAttribute("href", "/shop")
  const links = main.getByRole("link", { name: "See what's new" })
  await expect(links).toHaveCount(2)
  await expect(links.first()).toHaveAttribute("href", "/shop")
  await expectPageChecks(page)
})

test("the footer reaches every page the rules ask for, and no image credits page", async ({
  page,
}) => {
  await page.goto("/")
  const footer = page.getByRole("contentinfo")
  const legal = footer.getByRole("navigation", { name: "Legal" })
  const help = footer.getByRole("navigation", { name: "Help" })
  const stall = footer.getByRole("navigation", { name: "The stall" })
  const required: [Locator, string, string][] = [
    [help, "Help and contact", "/help"],
    [help, "Delivery and returns", "/policies/delivery-and-returns"],
    [help, "Cash on delivery", "/policies/cash-on-delivery"],
    [legal, "Terms of sale", "/policies/terms"],
    [legal, "Grievance redressal", "/policies/grievance"],
    [stall, "About us", "/about"],
  ]
  for (const [group, name, href] of required) {
    await expect(group.getByRole("link", { name, exact: true })).toHaveAttribute("href", href)
  }
  expect(await footer.locator('a[href*="credit" i]').count()).toBe(0)
  await expect(footer.getByText(/image credits/i)).toHaveCount(0)

  for (const [, , href] of required) {
    const response = await page.request.get(href)
    expect(response.status(), href).toBe(200)
  }
})
