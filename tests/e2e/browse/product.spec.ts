import { expect, test, type Locator, type Page } from "@playwright/test"

import {
  CRAFT_LINE,
  NOT_FOUND_HEADING,
  enlargeText,
  expectAccessible,
  expectBarReserved,
  expectCardsPerRow,
  expectFocusNeverBehindBar,
  expectNoBarRoom,
  expectNoOverflow,
  expectPageEndClearOfBar,
  expectPageHeading,
  expectTextInsideBoxes,
  expectPhotographCard,
  headerRow,
  waitForStreamedSections,
} from "./checks"

// Brought whole from the old repo in lesson 63 (ADR 0011). The not-found case, the buy bar's case
// of a client link and the store's own cases at the end run. The rest wait for their slice: the
// buy column under the pinned row for slice 23, the delivery check for slice 40, and every case
// that reads a piece's facts (its craft and place, its stock, an assorted design, a made-to-order
// piece, a sold one) for slices 41 and 32 (ADR 0067, ADR 0110). The buy bar's other two cases read the line over its
// button, the saree's chosen option or the bedspread's terms, so they wait for slice 32 too, and
// the store's own bar cases stand in on a piece of one variant and on a batch (ADR 0080). The gallery's two band cases name each thumbnail by its shot ("Up
// close."), so they wait for slice 32 too, and the store's own case for the band stands in until
// then (ADR 0068); the one at 639 px expects a square well, where the old store's was 4:5
// (ADR 0070). The lightbox's case waits for slice 32 too, since it reads a small batch's caption:
// the store's own lightbox case stands in, and zooms as the old one does (ADR 0069, ADR 0072).
// The first case's Similar pieces read each card's craft and place, so the store's own case for
// the row stands in until slice 41. The old bag.spec.ts's View bag cases open a piece by its
// stock line, "1 left in this batch", so the store's own buy row cases stand in for them until
// slice 32 as well, with revalidate.spec.ts's buy row case (ADR 0076). The old bag.spec.ts's
// quantity case runs since lesson 80 (ADR 0084), and the store's own quantity cases stay for the
// words beside the stepper once the bag holds some (ADR 0078). Its first drawer case reads a
// piece's craft and place, so the store's own drawer case stands in until slice 41 (ADR 0079).
//
// The product journey (04 T4.5, E.4.4, E.3, E.7, E.9): the seeded pieces the
// CI stack publishes, browsed through Caddy, in the four demo states the
// owner put in the seed for this ticket (issue #23): the saree with a
// blouse-piece option whose second value is sold out, the assorted hand
// fan, the made-to-order bedspread and the sold one-of-a-kind turtle. The
// page shows what each piece's facts support; the price, the stock line and
// the buy row follow `?variant=` in the server's own HTML, read as a crawler
// reads it, with no script; the delivery check answers the fakes' PINs; a
// handle the backend does not serve is not found; axe at 360 and 1280 px,
// nothing overflowing the viewport. On a phone the buy bar pins the price
// and Add to bag to the foot of the screen and adds the piece; from 768px
// there is none (ADR-142, #214). Over its button it names the bedspread's
// terms and the saree's chosen option, and a one-variant piece's bar is the
// button alone, the page reserving each bar's height (ADR-192, #244), and a
// page a client link reaches from it reserves none, though Next keeps the
// piece's page and its bar mounted, hidden (ADR-194, #254). On a phone the
// gallery's dots move it, and from 640 px its thumbnails under a photograph
// no taller than 60 % of the screen (ADR-343); the lightbox steps through
// the photographs with Previous and Next from 768px and its dots on a
// phone, its counter following, with no thumbnails, and returns focus on
// Escape (ADR-150, #215, ADR-270). The sold
// turtle's page leads with "This piece has found a home" over its muted
// price, then the way on to more dokra in the first screen, its record and
// the similar pieces, with no craft passage (ADR-146, ADR-153, #216).

const SAREE = "/products/yellow-floral-stripe-saree"
const FAN = "/products/painted-figural-hand-fan-set"
const BEDSPREAD = "/products/bird-vine-medallion-bedspread"
const TURTLE = "/products/dokra-openwork-turtle"
/** A small batch of three in one variant, which no journey buys. */
const IVORY_SAREE = "/products/ivory-bird-lotus-garden-saree"
/** A small batch's caption under its gallery (ADR-245). */
const BATCH_CAPTION = "These photos show the batch. Yours is one of its near-identical pieces."
/** 05's dust (#6B6157), the muted price's colour, as the browser computes it. */
const DUST = "rgb(107, 97, 87)"
/** 05's kajal (#221C16), the ink. */
const KAJAL = "rgb(34, 28, 22)"

async function expectCanonical(page: Page, path: string) {
  const origin = new URL(page.url()).origin
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `${origin}${path}`)
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /^index, follow$/)
}

/** The display price's line: the amount beside its GST note (the seller block repeats the amount as the MRP). */
function priceLine(main: Locator): Locator {
  return main.getByText("incl. GST", { exact: true }).locator("..")
}

/** The buy row's own Add to bag; on a phone the buy bar's "Add to bag, ₹…" is a second one. */
const addToBag = (main: Locator) => main.getByRole("button", { name: "Add to bag", exact: true })

type Offer = { url: string; availability: string }

/** The Product JSON-LD's offers: one per variant, each at its `?variant=` URL. */
async function offersOf(page: Page): Promise<Offer[]> {
  const scripts = page.locator('script[type="application/ld+json"]')
  await expect(scripts).toHaveCount(2)
  const product = JSON.parse((await scripts.first().textContent()) ?? "{}")
  expect(product["@type"]).toBe("Product")
  const offers = product.offers
  return offers["@type"] === "AggregateOffer" ? offers.offers : [offers]
}

test.skip("slice 41: a product page shows the piece, its provenance, its price and its live stock, and the option chosen", async ({
  page,
  isMobile,
}) => {
  await page.goto(SAREE)
  const main = page.getByRole("main")
  await expect(main.getByRole("heading", { level: 1 })).toHaveText("Yellow Floral Stripe Saree")
  const breadcrumb = main.getByRole("navigation", { name: "Breadcrumb" })
  await expect(
    breadcrumb.getByRole("link", { name: isMobile ? "Back to Textiles" : "Textiles", exact: true })
  ).toHaveAttribute("href", "/shop/textiles")
  // The trail ends at the category, since the h1 names the piece (ADR-244).
  await expect(breadcrumb.getByText("Yellow Floral Stripe Saree")).toHaveCount(0)

  // The page's one chalk aside over the title (ADR-136).
  await expect(main.locator('[lang="hi-Latn"]')).toHaveText("Achha chunaav!")
  await expect(main.locator('[lang="hi-Latn"] + h1')).toHaveCount(1)

  // The provenance line: the craft links, the place is plain, and the
  // wording says the place is the craft's association (owner decision 29).
  const provenance = main.locator("h1 + p")
  await expect(provenance).toHaveText("Kantha, a craft of Birbhum, West Bengal.")
  await expect(provenance.getByRole("link", { name: "Kantha" })).toHaveAttribute(
    "href",
    "/crafts/kantha"
  )

  // The gallery: a focusable track of the owner's photographs with alt text,
  // the batch's caption under it, and the controls the width calls for: on a
  // phone a 24px dot button per photograph and no arrows (ADR-150), from
  // 640px the thumbnails (ADR-343).
  const photos = main.getByRole("region", { name: "Photos" })
  await expect(photos).toHaveAttribute("tabindex", "0")
  const images = photos.getByRole("img")
  await expect(images).toHaveCount(2)
  for (const image of await images.all()) await expect(image).toHaveAttribute("alt", /\S/)
  // The piece's first photograph is its social card, in place of the brand
  // card (ADR-218, ADR-250).
  await expectPhotographCard(page, images.first())
  await expect(main.locator("figcaption")).toHaveText(`${BATCH_CAPTION} Photo 1 of 2`)
  await expect(main.getByRole("button", { name: "View larger", exact: true })).toBeVisible()
  await expect(main.getByRole("button", { name: /^(Previous|Next) photo$/ })).toHaveCount(0)
  const dot = main.getByRole("button", { name: "Photo 2 of 2", exact: true })
  const thumbnail = main.getByRole("button", { name: "Up close. Photo 2 of 2" })
  if (isMobile) {
    await expect(thumbnail).toBeHidden()
    const box = await dot.boundingBox()
    expect(box?.width).toBeGreaterThanOrEqual(24)
    expect(box?.height).toBeGreaterThanOrEqual(24)
    await dot.click()
    await expect(main.locator("figcaption")).toHaveText(`${BATCH_CAPTION} Photo 2 of 2`)
    await expect(dot).toHaveAttribute("aria-current", "true")
    // At 360 by 740 the saree's 108px bar stands over the dots (ADR-192), so
    // the click scrolls the page to reach one. Once the track's glide has
    // come to rest on the last photograph (a page scroll during it would
    // stop it), the photographs are brought back into view to read it.
    await expect
      .poll(() =>
        photos.evaluate((track) =>
          Math.round(track.scrollWidth - track.clientWidth - track.scrollLeft)
        )
      )
      .toBe(0)
    await photos.scrollIntoViewIfNeeded()
    await expect(images.nth(1)).toBeInViewport({ ratio: 0.9 })
    await expect(images.nth(0)).not.toBeInViewport()
  } else {
    await expect(dot).toBeHidden()
    await expect(thumbnail).toBeVisible()
    await thumbnail.click()
    await expect(main.locator("figcaption")).toHaveText(`${BATCH_CAPTION} Photo 2 of 2`)
    await expect(thumbnail).toHaveAttribute("aria-current", "true")
  }

  // The price of the selected variant with its GST note.
  await expect(priceLine(main)).toContainText("₹3,300")
  await expect(main.getByText("incl. GST", { exact: true })).toBeVisible()

  // The option picker: the chosen value is the current link, the sold-out
  // value is no link, disabled with its reason.
  const options = main.getByRole("list", { name: "Blouse piece" })
  const chosen = options.getByRole("link", { name: "Not included" })
  await expect(chosen).toHaveAttribute("aria-current", "true")
  await expect(chosen).toHaveAttribute("href", /\?variant=variant_/)
  const sold = options.getByText("Included (sold out)")
  await expect(sold).toHaveAttribute("aria-disabled", "true")
  expect(await options.getByRole("link", { name: /Included \(sold out\)/ }).count()).toBe(0)

  // The live stock and dispatch lines, the quantity choice, the buy row and the service line.
  await expect(main.locator("#stock-line")).toHaveText("3 left in this batch")
  await expect(main.getByText("Ready to ship. Leaves within 2 days.")).toBeVisible()
  await expect(main.getByRole("group", { name: "Quantity", exact: true })).toBeVisible()
  // The stock line gives the count, so nothing beside the quantity repeats it (ADR-244).
  await expect(main.getByText(/^\d+ available$/)).toHaveCount(0)
  await expect(addToBag(main)).toBeVisible()
  await expect(
    main.getByText(
      "Cash on delivery available. Return it within 7 days of delivery and we'll pick it up free."
    )
  ).toBeVisible()

  // About this piece: the description ending with the colour note, then the
  // facts with what's included; the delivery and seller rows closed under it.
  const about = main.getByRole("region", { name: "About this piece" })
  await expect(about.getByText("Photographed in daylight against a grey card.")).toBeVisible()
  await expect(about.locator("dt", { hasText: "Saree length" })).toBeVisible()
  await expect(about.locator("dd", { hasText: "One saree." })).toBeVisible()
  await expect(about.getByRole("link", { name: "Read about Kantha" })).toHaveCount(0)
  await expect(main.locator("details[open]")).toHaveCount(0)
  await main.locator("summary", { hasText: "Seller details" }).click()
  await expect(main.locator("dd", { hasText: "KANTHA-SAR-017" })).toBeVisible()

  // The craft passage after the record: the craft's name, its summary from
  // its content file, the link and the craft's count in the stall, before
  // the similar pieces; the provenance line gives the place, so the passage
  // does not (ADR-244).
  const passage = main.getByRole("region", { name: "About Kantha", exact: true })
  await expect(passage.getByRole("heading", { level: 2 })).toContainText("Kantha")
  await expect(passage).toContainText("Embroidery in simple running stitches")
  await expect(passage.getByText(/^Recorded in/)).toHaveCount(0)
  await expect(passage.getByRole("link", { name: "Read about Kantha" })).toHaveAttribute(
    "href",
    "/crafts/kantha"
  )
  await expect(passage.getByText(/^\d+ pieces in the stall$/)).toBeVisible()
  const passageBox = await passage.boundingBox()
  const recordBox = await about.boundingBox()
  const similar = main.getByRole("region", { name: "Similar pieces" })
  const similarBox = await similar.boundingBox()
  expect(recordBox && passageBox && recordBox.y < passageBox.y).toBe(true)
  expect(passageBox && similarBox && passageBox.y < similarBox.y).toBe(true)

  // Similar pieces rank the category first, then the craft (owner decision
  // 28): the saree's row is Textiles sarees, not the newer Kantha spectacle
  // cases of Home and living; two on a phone, four from 1024px.
  const similarTitles = similar.getByRole("heading", { level: 3 })
  await expect(similarTitles).toHaveCount(isMobile ? 2 : 4)
  await expectCardsPerRow(similar.getByRole("article"), isMobile ? 2 : 4)
  for (const title of await similarTitles.all()) await expect(title).toHaveText(/ Saree$/)
  // Similar pieces mix crafts and days, so each card keeps its craft and district (ADR-244).
  await expect(
    similar.getByRole("article").filter({ visible: true }).getByText(CRAFT_LINE)
  ).toHaveCount(isMobile ? 2 : 4)

  // Product JSON-LD with one offer per variant, and the canonical without a variant.
  const offers = await offersOf(page)
  expect(offers.map((offer) => offer.availability).sort()).toEqual([
    "https://schema.org/InStock",
    "https://schema.org/OutOfStock",
  ])
  await expectCanonical(page, SAREE)
  await expectNoOverflow(page)
  await expectAccessible(page)
})

/** The screen's height in the gallery's band journeys. */
const BAND_HEIGHT = 900

test.skip("slice 32: from 640 to 767 px the gallery's thumbnails run in a row under a photograph no taller than 60 % of the screen, with no dots", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "the band is wider than the phone's 360 px")
  // From 640 px the gallery takes the row of thumbnails and the capped well
  // it has from 768 px; the lightbox keeps its dots below 768 px (ADR-343,
  // ADR-270).
  for (const width of [640, 700, 767]) {
    await page.setViewportSize({ width, height: BAND_HEIGHT })
    await page.goto(SAREE)
    const main = page.getByRole("main")
    const photos = main.getByRole("region", { name: "Photos" })
    const well = (await photos.getByRole("button").first().boundingBox())!
    const caption = (await main.locator("figcaption").boundingBox())!
    const thumbnail = main.getByRole("button", { name: "Up close. Photo 2 of 2" })
    await expect(main.getByRole("button", { name: "Photo 2 of 2", exact: true })).toBeHidden()
    await expect(thumbnail).toBeVisible()
    expect(well.height).toBeLessThanOrEqual(BAND_HEIGHT * 0.6 + 1)
    expect((await thumbnail.boundingBox())!.y).toBeGreaterThan(caption.y + caption.height)
    await thumbnail.click()
    await expect(main.locator("figcaption")).toHaveText(`${BATCH_CAPTION} Photo 2 of 2`)
    await expect(thumbnail).toHaveAttribute("aria-current", "true")
    await expectNoOverflow(page)
    if (width !== 700) continue
    await expectAccessible(page)
    await main.getByRole("button", { name: "View larger", exact: true }).click()
    const dialog = page.getByRole("dialog")
    await expect(dialog.getByRole("button", { name: "Photo 1 of 2", exact: true })).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(dialog).toBeHidden()
  }
})

test.skip("slice 32: at 639 px the gallery keeps the phone's dots under a square photograph", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "the band's edge is wider than the phone's 360 px")
  await page.setViewportSize({ width: 639, height: BAND_HEIGHT })
  await page.goto(SAREE)
  const main = page.getByRole("main")
  const well = (await main
    .getByRole("region", { name: "Photos" })
    .getByRole("button")
    .first()
    .boundingBox())!
  await expect(main.getByRole("button", { name: "Up close. Photo 2 of 2" })).toBeHidden()
  await expect(main.getByRole("button", { name: "Photo 2 of 2", exact: true })).toBeVisible()
  // A square well, where the old store's was 4:5 (ADR 0070).
  expect(well.height).toBeCloseTo(well.width, 0)
})

test.skip("slice 32: the price, the stock line and the buy row follow ?variant= in the server's own HTML", async ({
  page,
}) => {
  await page.goto(SAREE)
  const offers = await offersOf(page)
  const sold = offers.find((offer) => offer.availability.endsWith("OutOfStock"))
  const inStock = offers.find((offer) => offer.availability.endsWith("InStock"))
  if (!sold || !inStock) throw new Error("the saree has an in-stock and a sold-out variant")

  // Read as a crawler reads it: the HTML the server wrote, no script run.
  const soldHtml = await (await page.request.get(sold.url)).text()
  expect(soldHtml).toContain("₹3,800")
  expect(soldHtml).toContain(">Sold out<")
  expect(soldHtml).not.toContain(">Add to bag<")
  expect(soldHtml).not.toContain("data-buy-bar")
  // The chosen chip carries its check icon before the value.
  expect(soldHtml).toMatch(
    /aria-current="true"[^>]*>(?:<svg[\s\S]*?<\/svg>)?Included(?:<!-- -->)? \(sold out\)</
  )
  expect(soldHtml).toMatch(
    /<link rel="canonical" href="[^"]*\/products\/yellow-floral-stripe-saree"/
  )
  const inStockHtml = await (await page.request.get(inStock.url)).text()
  expect(inStockHtml).toContain("₹3,300")
  expect(inStockHtml).toContain("3 left in this batch")
  expect(inStockHtml).toContain(">Add to bag<")
  // The phone's bar is in the server's HTML too, submitting the buy row's form.
  expect(inStockHtml).toMatch(
    /<button type="submit" form="add-to-bag"[^>]*>.*?Add to bag, ₹3,300<\/button>/
  )

  // And in the browser, the same URL shows the same state.
  await page.goto(new URL(sold.url).pathname + new URL(sold.url).search)
  const main = page.getByRole("main")
  await expect(priceLine(main)).toContainText("₹3,800")
  await expect(main.locator("#stock-line")).toHaveText("Sold out")
  await expect(main.getByRole("button", { name: /^Add to bag/ })).toHaveCount(0)
  await expect(page.locator("[data-buy-bar]")).toHaveCount(0)
  await expect(
    main.getByRole("list", { name: "Blouse piece" }).getByRole("link", { name: "Not included" })
  ).not.toHaveAttribute("aria-current", "true")
  await expectCanonical(page, SAREE)
  await expectAccessible(page)
})

test.skip("slice 32: an assorted design captions its first photograph and says what you receive", async ({
  page,
  isMobile,
}) => {
  await page.goto(FAN)
  const main = page.getByRole("main")
  await expect(main.getByRole("heading", { level: 1 })).toHaveText("Painted Figural Hand Fan")
  await expect(main.locator("figcaption")).toHaveText(
    "This photo shows the full set. We choose the one you get. Photo 1 of 4"
  )
  await expect(main.locator("dd", { hasText: "One hand fan." })).toBeVisible()
  await expect(
    main.getByText("One fan, design chosen by us; the photographs show the range.")
  ).toBeVisible()
  await expect(priceLine(main)).toContainText("₹599")
  if (!isMobile) {
    await expect(main.getByRole("button", { name: /Photo \d of 4$/ })).toHaveCount(4)
  }
  await expectNoOverflow(page)
  await expectAccessible(page)
})

test.skip("slice 32: a made-to-order piece states its lead time and its terms as facts", async ({
  page,
}) => {
  await page.goto(BEDSPREAD)
  const main = page.getByRole("main")
  await expect(main.getByText("Made after you order. Leaves in 21 to 28 days.")).toBeVisible()
  await expect(main.locator("#stock-line")).toHaveCount(0)
  await expect(main.getByText("Quantity 1", { exact: true })).toBeVisible()
  await expect(main.getByRole("group", { name: "Quantity", exact: true })).toHaveCount(0)
  // The service line under the buy row, which the phone's bar repeats over
  // its button (ADR-192): in the page at every width, the bar's copy hidden
  // from 768px.
  const terms = main.getByText("Made to order: no returns, no cash on delivery.")
  await expect(terms).toHaveCount(2)
  await expect(terms.first()).toBeVisible()
  await expect(main.getByText("One bedspread. Frame not included.")).toBeVisible()
  expect(await main.getByText("Cash on delivery available").count()).toBe(0)
  await expect(addToBag(main)).toBeVisible()
  // A fact, never a warning: no notice on the page, and its two live
  // regions (the buy row's and the delivery check's) wait empty; the
  // gallery's third states the photograph's place.
  await expect(page.locator("main [data-slot='notice']")).toHaveCount(0)
  const statuses = page.locator("main [role='status']")
  await expect(page.locator("main figcaption [role='status']")).toHaveText(/^Photo 1 of \d$/)
  await expect(statuses.filter({ hasNotText: /^Photo \d of \d$/ })).toHaveText(["", ""])
  const offers = await offersOf(page)
  expect(offers.map((offer) => offer.availability)).toEqual(["https://schema.org/PreOrder"])
  await expectAccessible(page)
})

/** Where each locator's box starts down the page, in the order given. */
const topsOf = (locators: readonly Locator[]) =>
  Promise.all(locators.map(async (locator) => (await locator.boundingBox())?.y ?? Number.NaN))

test.skip("slice 41: a sold one-of-a-kind piece leads with having found a home over its muted price, a way on to more of its craft and its record, then similar pieces, with nothing to buy and no craft passage", async ({
  page,
  isMobile,
}) => {
  expect((await page.request.get(TURTLE)).status()).toBe(200)
  await page.goto(TURTLE)
  const main = page.getByRole("main")
  const title = main.getByRole("heading", { level: 1 })
  await expect(title).toHaveText("Dokra Openwork Turtle")
  const stock = main.locator("#stock-line")
  await expect(stock).toHaveText("This piece has found a home")
  // Nothing outranks the line (#158): the price muted in dust at every size
  // (ADR-146), no larger than the line, and no aside over the title.
  const price = priceLine(main)
  const amount = price.getByText("₹2,200", { exact: true })
  await expect(amount).toHaveCSS("color", DUST)
  const fontSize = (locator: Locator) =>
    locator.evaluate((element) => Number.parseFloat(getComputedStyle(element).fontSize))
  expect(await fontSize(amount)).toBeLessThanOrEqual(
    await fontSize(stock.getByText("This piece has found a home"))
  )
  await expect(main.locator('[lang="hi-Latn"]')).toHaveCount(0)
  // The note: the craft's other pieces still in the stall, and the way to them.
  const more = main.getByRole("link", { name: "See more Dokra" })
  await expect(more).toHaveAttribute("href", "/crafts/dokra")
  await expect(more.locator("..")).toContainText(
    /^\d+ other Dokra pieces? (?:is|are) still in the stall\./
  )
  const about = main.getByRole("heading", { name: "About this piece", level: 2 })
  const record = main.locator("details")
  await expect(record).toHaveCount(2)
  const similar = main.getByRole("region", { name: "Similar pieces" })
  await expect(similar.getByRole("heading", { level: 2 })).toHaveText("Similar pieces")
  // The row holds three or more; a phone shows its first two.
  expect(await similar.locator("article").count()).toBeGreaterThanOrEqual(3)
  // Nothing to buy, and no craft passage (ADR-153): the provenance line and
  // the note lead to the craft.
  await expect(main.getByRole("button", { name: /^Add to bag/ })).toHaveCount(0)
  await expect(page.locator("[data-buy-bar]")).toHaveCount(0)
  await expect(main.getByLabel("PIN code")).toHaveCount(0)
  await expect(main.getByRole("region", { name: "About Dokra", exact: true })).toHaveCount(0)

  // The page's order, the same at every size: the title, the stock line,
  // the price, the note's link, the record, then the similar pieces.
  const tops = await topsOf([title, stock, price, more, about, record.last(), similar])
  expect(tops).not.toContain(Number.NaN)
  expect(tops).toEqual(tops.toSorted((a, b) => a - b))
  // The record stands in the buy column, on the title's line: from 1024px
  // beside the gallery, where the column stood empty.
  const titleBox = await title.boundingBox()
  const aboutBox = await about.boundingBox()
  expect(titleBox && aboutBox && Math.abs(aboutBox.x - titleBox.x) < 1).toBe(true)
  await expectNoOverflow(page)
  await expectAccessible(page)

  // #158's target: at 1280 by 800 and 1440 by 900 the way on to pieces that
  // can still be bought is in the first screen.
  if (!isMobile) {
    for (const viewport of [
      { width: 1280, height: 800 },
      { width: 1440, height: 900 },
    ]) {
      await page.setViewportSize(viewport)
      await page.goto(TURTLE)
      const box = await more.boundingBox()
      expect(box && box.y + box.height <= viewport.height).toBe(true)
    }
  }

  const offers = await offersOf(page)
  expect(offers.map((offer) => offer.availability)).toEqual(["https://schema.org/OutOfStock"])
  await expectCanonical(page, TURTLE)
  // A sold piece leaves the listings.
  await page.goto("/shop/art")
  expect(await page.getByRole("main").locator(`a[href="${TURTLE}"]`).count()).toBe(0)
  await expectAccessible(page)
})

test.skip("slice 40: the delivery check answers a served PIN with a dated window, a PIN nobody serves with a refusal, and a short PIN with the field's error", async ({
  page,
}) => {
  await page.goto(SAREE)
  const main = page.getByRole("main")
  const field = main.getByLabel("PIN code")
  const check = main.getByRole("button", { name: "Check" })
  await expect(main.getByText("When will it reach you?")).toBeVisible()
  await expect(field).toHaveValue("")
  await expect(field).toHaveAttribute("inputmode", "numeric")
  await expect(field).toHaveAttribute("autocomplete", "postal-code")

  await field.fill("700029")
  await check.click()
  const status = main.locator("form:has([name='pincode']) [role='status']")
  await expect(status).toHaveText(
    /^Reaches 700029 by \p{L}+ \d{1,2}\s\p{L}+\. Cash on delivery is available there\.$/u
  )

  await field.fill("794001")
  await check.click()
  await expect(status).toHaveText("We can't deliver to 794001 yet. Try another PIN code.")
  // The one answer that asks for another PIN marks the field, with itself as the reason.
  await expect(field).toHaveAttribute("aria-invalid", "true")
  await expect(field).toHaveAccessibleDescription(
    "We can't deliver to 794001 yet. Try another PIN code."
  )

  await field.fill("12")
  await check.click()
  await expect(main.getByText("Enter all 6 digits of your PIN code, like 700019.")).toBeVisible()
  await expect(field).toHaveAttribute("aria-invalid", "true")
  await expect(field).toBeFocused()
  await expectAccessible(page)

  // A made-to-order piece's window counts its own lead time, and says
  // nothing about cash on delivery.
  await page.goto(BEDSPREAD)
  await page.getByRole("main").getByLabel("PIN code").fill("700029")
  await page.getByRole("main").getByRole("button", { name: "Check" }).click()
  await expect(page.locator("main form:has([name='pincode']) [role='status']")).toHaveText(
    /^Reaches 700029 by \p{L}+ \d{1,2}\s\p{L}+\.$/u
  )
})

// From 1024 px a piece's buy column stays in view 24 px under the header's
// pinned row on a screen tall enough to hold it under the row, 55.5 rem (05
// §7.11; ADR-166, ADR-253): at 1440 × 900 it sticks there as the gallery
// scrolls; at 1280 × 800 it scrolls with the page.
test.skip("slice 23: from 1024 px the buy column stays 24 px under the pinned row at 1440 × 900 and scrolls with the page at 1280 × 800", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "the buy column is beside the gallery from 1024 px")
  // The nearest sticky box round the piece's title, and its top.
  const stuck = () =>
    page
      .getByRole("main")
      .getByRole("heading", { level: 1 })
      .evaluate((heading) => {
        for (let box = heading.parentElement; box; box = box.parentElement) {
          if (getComputedStyle(box).position === "sticky") return box.getBoundingClientRect().top
        }
        return null
      })
  for (const [width, height, sticks] of [
    [1440, 900, true],
    [1280, 800, false],
  ] as const) {
    await page.setViewportSize({ width, height })
    await page.goto(SAREE)
    await waitForStreamedSections(page)
    await page.evaluate(() => window.scrollTo(0, 400))
    const row = (await headerRow(page).boundingBox())!
    expect(row.y).toBe(0)
    if (sticks) await expect.poll(stuck).toBeCloseTo(row.height + 24, 0)
    else expect(await stuck()).toBeNull()
  }
})

test.skip("slice 32: View larger, and the photograph itself, open the lightbox, which steps through the photographs and closes on Escape", async ({
  page,
  isMobile,
}) => {
  await page.goto(SAREE)
  const main = page.getByRole("main")
  const viewLarger = main.getByRole("button", { name: "View larger", exact: true })
  await viewLarger.click()
  const dialog = page.getByRole("dialog", { name: "Yellow Floral Stripe Saree" })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole("button", { name: "Close", exact: true })).toBeFocused()

  // The counter, the photograph's scroller and the batch caption (05 §7.12),
  // and no thumbnails at any width: the photographs are its only images (ADR-270).
  const counter = dialog.getByRole("status")
  const photograph = (name: string) => dialog.getByRole("region", { name, exact: true })
  await expect(counter).toHaveText("Photo 1 of 2")
  await expect(photograph("Photo 1 of 2")).toBeVisible()
  await expect(dialog.getByRole("button", { name: /^Up close\./ })).toHaveCount(0)
  await expect(dialog.locator("img")).toHaveCount(2)
  await expect(dialog.getByText(BATCH_CAPTION)).toBeVisible()

  // A second press once the first has drawn but before its smooth scroll has
  // started, as on a busy phone: the second wins, and the scroll still on its
  // way to the first photograph neither moves the track nor leaves the next
  // swipe unheard (lib/slide-track.ts). A phone presses its dots, a wider
  // screen Next and then Previous.
  const presses = await dialog.evaluate(
    async (node, [forth, back]) => {
      const press = (name: string) =>
        node.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)?.click()
      const track = node.querySelector('[role="region"]')?.parentElement
      press(forth)
      await Promise.resolve()
      const between = {
        counter: node.querySelector('[role="status"]')?.textContent,
        scrolled: track?.scrollLeft,
      }
      press(back)
      // A smooth scroll still under way would have landed within a second.
      await new Promise((resolve) => setTimeout(resolve, 1_000))
      return { between, rest: track?.scrollLeft }
    },
    isMobile
      ? (["Photo 2 of 2", "Photo 1 of 2"] as const)
      : (["Next photo", "Previous photo"] as const)
  )
  expect(presses).toEqual({ between: { counter: "Photo 2 of 2", scrolled: 0 }, rest: 0 })
  await expect(counter).toHaveText("Photo 1 of 2")

  const previous = dialog.getByRole("button", { name: "Previous photo" })
  const next = dialog.getByRole("button", { name: "Next photo" })
  if (isMobile) {
    // A phone swipes, presses a dot or pinches: no arrows and no zoom buttons.
    await expect(next).toBeHidden()
    await expect(dialog.getByRole("button", { name: "Zoom in" })).toBeHidden()
    // The owner dropped the old hint under the photograph on 5 December 2026 (ADR 0069).
    await expect(dialog.getByText(/^Swipe for the next photo/)).toHaveCount(0)
    // A 24px dot per photograph, under the photograph; the pressed one is current.
    const dot = dialog.getByRole("button", { name: "Photo 2 of 2", exact: true })
    expect(await dot.boundingBox()).toMatchObject({ width: 24, height: 24 })
    await dot.click()
    await expect(counter).toHaveText("Photo 2 of 2")
    await expect(dot).toHaveAttribute("aria-current", "true")
    await dialog.getByRole("button", { name: "Photo 1 of 2", exact: true }).click()
    await expect(counter).toHaveText("Photo 1 of 2")
    await expect(dot).not.toHaveAttribute("aria-current")
    // From the photograph at rest, a touch swipe moves it, and a pinch zooms
    // the photograph shown.
    await expect
      .poll(() => photograph("Photo 1 of 2").evaluate((node) => node.parentElement?.scrollLeft))
      .toBe(0)
    const cdp = await page.context().newCDPSession(page)
    const box = await photograph("Photo 1 of 2").boundingBox()
    if (!box) throw new Error("The lightbox's photograph has no box")
    const [x, y] = [Math.round(box.x + box.width / 2), Math.round(box.y + box.height / 2)]
    // One finger dragged across nine tenths of the photograph, as touch
    // events: Chromium on Linux, where the release runs, turns a synthesized
    // touch scroll gesture into no scroll at all (release run 38116544742,
    // reproduced in Playwright's Linux image), while a dragged touch scrolls
    // there as on macOS.
    const [from, to] = [box.x + box.width * 0.95, box.x + box.width * 0.05]
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: from, y, id: 1 }],
    })
    for (let step = 1; step <= 12; step++) {
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: from + ((to - from) * step) / 12, y, id: 1 }],
      })
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
    await expect(counter).toHaveText("Photo 2 of 2")
    const fingers = (spread: number) => [
      { x: x - spread, y, id: 1 },
      { x: x + spread, y, id: 2 },
    ]
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: fingers(30) })
    for (const spread of [50, 70, 90]) {
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: fingers(spread),
      })
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
    await expect(photograph("Photo 2 of 2, zoomed")).toBeVisible()
  } else {
    // On a 1280 by 720 laptop the photograph's square is bound by the
    // height, which only the caption shares, so it is larger than the 474px
    // a strip of thumbnails would leave it (ADR-270).
    await page.setViewportSize({ width: 1280, height: 720 })
    await expect
      .poll(() =>
        photograph("Photo 1 of 2").evaluate((node) => {
          const square = node.parentElement?.parentElement
          const [width, height] = [square?.offsetWidth ?? 0, square?.offsetHeight ?? 0]
          return {
            square: width === height,
            boundByHeight: height === square?.parentElement?.clientHeight,
            larger: width > 474,
          }
        })
      )
      .toEqual({ square: true, boundByHeight: true, larger: true })
    // Previous is disabled on the first, Next on the last; the counter follows.
    await expect(previous).toHaveAttribute("aria-disabled", "true")
    await next.click()
    await expect(counter).toHaveText("Photo 2 of 2")
    await expect(photograph("Photo 2 of 2")).toBeVisible()
    await expect(next).toHaveAttribute("aria-disabled", "true")
    await expect(previous).not.toHaveAttribute("aria-disabled")
    await previous.click()
    await expect(counter).toHaveText("Photo 1 of 2")
    await expect(previous).toHaveAttribute("aria-disabled", "true")
    // The arrow keys step through them too, and focus stays on the photograph shown.
    await photograph("Photo 1 of 2").focus()
    await page.keyboard.press("ArrowRight")
    await expect(counter).toHaveText("Photo 2 of 2")
    await expect(photograph("Photo 2 of 2")).toBeFocused()
    await page.keyboard.press("ArrowLeft")
    await expect(counter).toHaveText("Photo 1 of 2")
    // Zoom in draws the photograph larger than its scroller, which then pans.
    await dialog.getByRole("button", { name: "Zoom in" }).click()
    const zoomed = photograph("Photo 1 of 2, zoomed")
    await expect
      .poll(() => zoomed.evaluate((node) => node.scrollWidth > node.clientWidth))
      .toBe(true)
    await dialog.getByRole("button", { name: "Zoom out" }).click()
    await expect(dialog.getByRole("button", { name: "Zoom out" })).toHaveAttribute(
      "aria-disabled",
      "true"
    )
  }
  await expectAccessible(page)
  await page.keyboard.press("Escape")
  await expect(dialog).toBeHidden()
  await expect(viewLarger).toBeFocused()
  // It opens on the photograph the gallery shows.
  await main
    .getByRole("button", {
      name: isMobile ? "Photo 2 of 2" : "Up close. Photo 2 of 2",
      exact: true,
    })
    .click()
  await viewLarger.click()
  await expect(counter).toHaveText("Photo 2 of 2")
  await expect(photograph("Photo 2 of 2")).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(dialog).toBeHidden()
  // The photograph is a trigger too, and takes focus back when the viewer closes.
  const photo = main.getByRole("region", { name: "Photos" }).getByRole("button").first()
  await expect(photo).toHaveAccessibleName(/^View larger: /)
  await photo.click()
  await expect(dialog).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(dialog).toBeHidden()
  await expect(photo).toBeFocused()
})

test.skip("slice 32: on a phone the buy bar pins the price and Add to bag to the first screen and adds the piece; from 768px there is none", async ({
  page,
  isMobile,
}) => {
  // The saree's bar carries its chosen option over the button (ADR-192).
  const bar = page.locator('[data-buy-bar="piece-line"]')
  if (!isMobile) {
    await page.goto(SAREE)
    await expect(addToBag(page.getByRole("main"))).toBeVisible()
    await expect(bar).toBeHidden()
    // Nor its room: the page keeps nothing free for a bar it does not show.
    await expectNoBarRoom(page)
    return
  }
  // #157's target: the price and the action in the first screen of the
  // phones it measured, and of the journey's own 360 by 740.
  for (const viewport of [
    { width: 360, height: 800 },
    { width: 390, height: 844 },
    { width: 360, height: 740 },
  ]) {
    await page.setViewportSize(viewport)
    await page.goto(SAREE)
    const button = bar.getByRole("button", { name: "Add to bag, ₹3,300" })
    await expect(button).toBeVisible()
    const box = await bar.boundingBox()
    expect(box && box.y >= 0 && box.y + box.height <= viewport.height + 0.5).toBe(true)
    // The page keeps the bar's height free at its foot.
    await expectBarReserved(page, bar, 108)
  }
  await expectNoOverflow(page)
  await expectAccessible(page)

  // The bar submits the buy row's own form: the piece goes into the bag,
  // the bag drawer confirms it, and the bar hides while the drawer is open.
  const banner = page.getByRole("banner")
  await bar.getByRole("button", { name: "Add to bag, ₹3,300" }).click()
  const drawer = page.getByRole("dialog", { name: "Added to your bag" })
  await expect(drawer).toBeVisible()
  await expect(drawer).toContainText("Yellow Floral Stripe Saree")
  await expect(bar).toBeHidden()
  await drawer.getByRole("button", { name: "Close bag" }).click()
  await expect(drawer).toBeHidden()
  await expect(bar).toBeVisible()
  // Once the sheet has gone, focus is back on the bar that opened it (05
  // §7.37), on its control as the add redrew it, never on the buy row's button.
  await expect(page.locator("[data-slot=sheet-content]")).toHaveCount(0)
  await expect(bar.locator("a[href], button").first()).toBeFocused()
  await expect(banner.getByRole("link", { name: /^Bag/ })).toHaveAccessibleName(/1 piece/)
})

test.skip("slice 32: on a phone the bar names a made-to-order piece's terms or the chosen option 12px over Add to bag, and a one-variant piece's bar is the button alone", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "the bar is a phone's (ADR-142)")
  for (const { path, line, colour } of [
    { path: BEDSPREAD, line: "Made to order: no returns, no cash on delivery.", colour: KAJAL },
    { path: SAREE, line: "Blouse piece: Not included", colour: DUST },
  ]) {
    await page.goto(path)
    const bar = page.locator('[data-buy-bar="piece-line"]')
    const button = bar.getByRole("button", { name: /^Add to bag, ₹/ })
    const words = bar.getByText(line, { exact: true })
    await expect(button).toBeVisible()
    await expect(words).toBeVisible()
    await expect(words).toHaveCSS("color", colour)
    // The line describes the button, so a screen reader hears it there too.
    await expect(button).toHaveAccessibleDescription(line)
    const [above, below] = await Promise.all([words.boundingBox(), button.boundingBox()])
    expect(above && below && below.y - (above.y + above.height)).toBeCloseTo(12, 0)
    await expectBarReserved(page, bar, 108)
    await expectNoOverflow(page)
  }

  // A one-variant small batch: no line, and the 76px bar.
  await page.goto(IVORY_SAREE)
  const bar = page.locator('[data-buy-bar="piece"]')
  await expect(bar.getByRole("button", { name: "Add to bag, ₹4,800" })).toBeVisible()
  await expect(bar.locator("p")).toHaveCount(0)
  await expect(page.locator('[data-buy-bar="piece-line"]')).toHaveCount(0)
  await expectBarReserved(page, bar, 76)
  await expectNoOverflow(page)
})

// Enlarged text on a phone (WCAG 2.2 1.4.4 and 2.4.11; ADR-195, #296): the
// bar grows with its words, its line kept to one line, and the room it
// takes is its own, so the page's end scrolls clear of it at any size and
// a keyboard walk leaves no control entirely behind it.
test.skip("slice 32: on a phone with the text enlarged, the bar's line stays one line, no focused control is entirely behind the bar, and the page's end scrolls clear of it", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "the bar is a phone's (ADR-142)")
  for (const { path, kind, line } of [
    {
      path: BEDSPREAD,
      kind: "piece-line",
      line: "Made to order: no returns, no cash on delivery.",
    },
    { path: SAREE, kind: "piece-line", line: "Blouse piece: Not included" },
    { path: IVORY_SAREE, kind: "piece", line: null },
  ]) {
    for (const percent of [150, 200]) {
      await test.step(`${path} at ${percent} %`, async () => {
        await page.goto(path)
        await waitForStreamedSections(page)
        await enlargeText(page, percent)
        const bar = page.locator(`[data-buy-bar="${kind}"]`)
        const button = bar.getByRole("button", { name: /^Add to bag, ₹/ })
        await expect(button).toBeVisible()
        if (line) {
          // One line, cut short where it must, its words in full in the button's description.
          const words = bar.locator("p")
          const [height, lineHeight] = await words.evaluate((element) => [
            element.getBoundingClientRect().height,
            Number.parseFloat(getComputedStyle(element).lineHeight),
          ])
          expect(height).toBeCloseTo(lineHeight, 0)
          await expect(button).toHaveAccessibleDescription(line)
        }
        await expectFocusNeverBehindBar(page, bar)
        await expectPageEndClearOfBar(page, bar)
        await expectNoOverflow(page)
      })
    }
  }
})

test("on a phone a page reached from a piece's page by a client link keeps no room for the piece's bar, and the piece's page keeps it again on the way back", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "the bar is a phone's (ADR-142)")
  await page.goto(IVORY_SAREE)
  const bar = page.locator('[data-buy-bar="piece"]')
  await expect(bar.getByRole("button", { name: "Add to bag, ₹4,800" })).toBeVisible()
  await expectBarReserved(page, bar, 76)

  // The lockup is a client link: Next keeps the piece's page mounted and
  // hidden, its bar with it (ADR-122), and the bar counts for nothing on the
  // home page, which has none of its own.
  await page.getByRole("banner").getByRole("link", { name: "artisankatha, home" }).click()
  await expect(page).toHaveURL((url) => url.pathname === "/")
  await expectPageHeading(page.getByRole("main"), /\S/)
  await expect(bar).toHaveCount(1)
  await expect(bar).toBeHidden()
  await expectNoBarRoom(page)

  // Back on the piece's page, its bar is shown and counts again.
  await page.goBack()
  await expectPageHeading(page.getByRole("main"), "Ivory Bird & Lotus Garden Saree")
  await expect(bar).toBeVisible()
  await expectBarReserved(page, bar, 76)
})

test("a handle the backend does not serve is not found", async ({ page }) => {
  await page.goto("/products/no-such-piece")
  const main = page.getByRole("main")
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(NOT_FOUND_HEADING)
  const robots = page.locator('meta[name="robots"]')
  expect(await robots.count()).toBeGreaterThan(0)
  for (const tag of await robots.all()) await expect(tag).toHaveAttribute("content", /noindex/)
  // A handle off the slug rule never reaches the backend, and answers the same.
  await page.goto("/products/Not%20A%20Handle")
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(NOT_FOUND_HEADING)
})

// The store's own cases, for what lesson 63 builds while the old cases above wait (ADR 0067).

/** Three photographs, in Home and living. */
const DIARY = "/products/sky-blue-floral-diary"

test("a piece's trail ends at its kind, on a phone as the way back, and About this piece follows", async ({
  page,
  isMobile,
}) => {
  await page.goto(SAREE)
  const main = page.getByRole("main")
  await expectPageHeading(main, "Yellow Floral Stripe Saree")
  // The old first case's trail, which waits above with the piece's facts.
  const breadcrumb = main.getByRole("navigation", { name: "Breadcrumb" })
  await expect(
    breadcrumb.getByRole("link", { name: isMobile ? "Back to Textiles" : "Textiles", exact: true })
  ).toHaveAttribute("href", "/shop/textiles")
  await expect(breadcrumb.getByText("Yellow Floral Stripe Saree")).toHaveCount(0)
  const about = main.getByRole("region", { name: "About this piece" })
  await expect(about.getByRole("heading", { level: 2 })).toHaveText("About this piece")
  await expect(about.getByRole("paragraph").last()).toHaveText(
    "Photographed in daylight against a grey card. Your screen may shift the colour slightly."
  )
  await expectAccessible(page)
  await expectNoOverflow(page)
})

test("a piece's photographs sit in one row that the keyboard reaches and moves a photograph at a time", async ({
  page,
  isMobile,
}) => {
  await page.goto(DIARY)
  const main = page.getByRole("main")
  const photos = main.getByRole("region", { name: "Photos" })
  const slides = photos.getByRole("group")
  await expect(slides).toHaveCount(3)
  await expect(slides.nth(1)).toHaveAccessibleName("2 of 3")
  const imgs = photos.getByRole("img", { name: "Sky Blue Floral Diary" })
  await expect(imgs.first()).toHaveAttribute("fetchpriority", "high")
  await expect(imgs.nth(1)).toHaveAttribute("fetchpriority", "low")
  // The row comes next after the trail, and after the three thumbnails that stand at its left from
  // 1024 px. An arrow key moves it on by one whole photograph.
  await main.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link").last().focus()
  for (let press = 0; press < (isMobile ? 1 : 4); press += 1) await page.keyboard.press("Tab")
  await expect(photos).toBeFocused()
  const place = () => photos.evaluate((row) => row.scrollLeft / row.clientWidth)
  await page.keyboard.press("ArrowRight")
  await expect.poll(place).toBeCloseTo(1, 2)
  await expect
    .poll(() => imgs.nth(1).evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth))
    .toBeGreaterThan(0)
  await page.keyboard.press("ArrowLeft")
  await expect.poll(place).toBeCloseTo(0, 2)
  await expectNoOverflow(page)
})

test("the gallery's dots on a phone, and its thumbnails at its left from 1024 px, move the row, mark the photograph shown, and say its place", async ({
  page,
  isMobile,
}) => {
  await page.goto(DIARY)
  const main = page.getByRole("main")
  const photos = main.getByRole("region", { name: "Photos" })
  const place = () => photos.evaluate((row) => row.scrollLeft / row.clientWidth)
  const photo = (n: number) => main.getByRole("button", { name: `Photo ${n} of 3`, exact: true })
  const said = main.getByRole("status").filter({ hasText: /^Photo \d of 3$/ })
  // A dot is a 24 px button under the row. A thumbnail stands at the row's left.
  await expect(photo(1)).toBeVisible()
  const row = (await photos.boundingBox())!
  const first = (await photo(1).boundingBox())!
  if (isMobile) {
    expect(first.width).toBe(24)
    expect(first.y).toBeGreaterThan(row.y + row.height)
  } else expect(first.x + first.width).toBeLessThan(row.x)
  await expect(photo(1)).toHaveAttribute("aria-current", "true")
  await expect(said).toHaveCount(0)
  await photo(3).click()
  await expect(photo(3)).toHaveAttribute("aria-current", "true")
  await expect(photo(1)).not.toHaveAttribute("aria-current")
  await expect.poll(place).toBeCloseTo(2, 2)
  await expect(said).toHaveText("Photo 3 of 3")
  // The row moved by its own keys marks and says its new place as well.
  await photos.focus()
  await page.keyboard.press("ArrowLeft")
  await expect.poll(place).toBeCloseTo(1, 2)
  await expect(photo(2)).toHaveAttribute("aria-current", "true")
  await expect(said).toHaveText("Photo 2 of 3")
  await expectAccessible(page)
})

test("from 640 to 1023 px the gallery's thumbnails run in a row under a square photograph no taller than 60 % of the screen, and at 639 px its dots sit under a square photograph", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "the band is wider than the phone's 360 px")
  // The two old band cases above wait for each thumbnail's name by its shot (slice 32).
  for (const width of [639, 640, 1023]) {
    await page.setViewportSize({ width, height: BAND_HEIGHT })
    await page.goto(DIARY)
    const main = page.getByRole("main")
    const slide = main.getByRole("region", { name: "Photos" }).getByRole("group").first()
    const marker = main.getByRole("button", { name: "Photo 2 of 3", exact: true })
    await expect(marker).toBeVisible()
    const well = (await slide.boundingBox())!
    const second = (await marker.boundingBox())!
    expect(second.y).toBeGreaterThan(well.y + well.height)
    expect(well.height).toBeCloseTo(well.width, 0)
    if (width === 639) {
      expect(second.width).toBe(24)
    } else {
      // A 64 px photograph, 3 px inside its 2 px ring.
      expect(second.width).toBe(74)
      expect(well.height).toBeLessThanOrEqual(BAND_HEIGHT * 0.6 + 1)
    }
    await expectNoOverflow(page)
  }
})

test("View larger and each photograph open the lightbox on the photograph shown, which steps by its dots on a phone and its arrows from 768 px, zooms by a pinch, a double tap and its buttons, and gives the focus back on Escape", async ({
  page,
  isMobile,
}) => {
  // The old case above also reads a small batch's caption, which waits for slice 32.
  await page.goto(DIARY)
  const main = page.getByRole("main")
  const viewLarger = main.getByRole("button", { name: "View larger", exact: true })
  // Under the photograph, as wide as its words, at every width.
  await expect(viewLarger).toBeVisible()
  const row = (await main.getByRole("region", { name: "Photos" }).boundingBox())!
  const words = (await viewLarger.boundingBox())!
  expect(words.y).toBeGreaterThan(row.y + row.height)
  expect(words.width).toBeLessThan(row.width / 2)
  await viewLarger.click()
  const dialog = page.getByRole("dialog", { name: "Sky Blue Floral Diary" })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole("button", { name: "Close", exact: true })).toBeFocused()
  const counter = dialog.getByRole("status")
  const photograph = (name: string) => dialog.getByRole("region", { name, exact: true })
  await expect(counter).toHaveText("Photo 1 of 3")
  await expect(photograph("Photo 1 of 3")).toBeVisible()
  await expect(dialog.locator("img")).toHaveCount(3)

  // A second press once the first has drawn but before its smooth scroll has started, as on a busy
  // phone: the second wins, and the scroll on its way to the first neither moves the row nor
  // leaves the next swipe unheard. A phone presses its dots, a wider screen Next, then Previous.
  const presses = await dialog.evaluate(
    async (node, [forth, back]) => {
      const press = (name: string) =>
        node.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)?.click()
      const row = node.querySelector('[role="region"]')?.parentElement
      press(forth)
      await Promise.resolve()
      const between = {
        counter: node.querySelector('[role="status"]')?.textContent,
        scrolled: row?.scrollLeft,
      }
      press(back)
      // A smooth scroll still under way would have landed within a second.
      await new Promise((resolve) => setTimeout(resolve, 1_000))
      return { between, rest: row?.scrollLeft }
    },
    isMobile
      ? (["Photo 2 of 3", "Photo 1 of 3"] as const)
      : (["Next photo", "Previous photo"] as const)
  )
  expect(presses).toEqual({ between: { counter: "Photo 2 of 3", scrolled: 0 }, rest: 0 })
  await expect(counter).toHaveText("Photo 1 of 3")

  const previous = dialog.getByRole("button", { name: "Previous photo" })
  const next = dialog.getByRole("button", { name: "Next photo" })
  if (isMobile) {
    // A phone swipes, presses a dot or pinches: no arrows, no zoom buttons and no hint in words.
    await expect(next).toBeHidden()
    await expect(dialog.getByRole("button", { name: "Zoom in" })).toBeHidden()
    await expect(dialog.getByText(/^Swipe for the next photo/)).toHaveCount(0)
    // A 24 px dot per photograph, under the photograph; the pressed one is current.
    const dot = dialog.getByRole("button", { name: "Photo 3 of 3", exact: true })
    expect(await dot.boundingBox()).toMatchObject({ width: 24, height: 24 })
    await dot.click()
    await expect(counter).toHaveText("Photo 3 of 3")
    await expect(dot).toHaveAttribute("aria-current", "true")
    await dialog.getByRole("button", { name: "Photo 1 of 3", exact: true }).click()
    await expect(counter).toHaveText("Photo 1 of 3")
    await expect(dot).not.toHaveAttribute("aria-current")
    // From the photograph at rest, one finger dragged across nine tenths of it moves the row on.
    // Touch events, as the old case sends them: Linux's Chromium turns a synthesized touch scroll
    // gesture into no scroll at all. One move a frame, as a finger sends them: twelve moves sent at
    // once left the row where it was in one run of eight on a busy Mac.
    await expect
      .poll(() => photograph("Photo 1 of 3").evaluate((node) => node.parentElement?.scrollLeft))
      .toBe(0)
    const box = (await photograph("Photo 1 of 3").boundingBox())!
    const y = Math.round(box.y + box.height / 2)
    const [from, to] = [box.x + box.width * 0.95, box.x + box.width * 0.05]
    const cdp = await page.context().newCDPSession(page)
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: from, y, id: 1 }],
    })
    for (let step = 1; step <= 12; step++) {
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: from + ((to - from) * step) / 12, y, id: 1 }],
      })
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)))
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
    await expect(counter).toHaveText("Photo 2 of 3")

    // Two fingers spread apart zoom the photograph shown about the point between them: three times
    // as far apart, three times the size, its middle kept in the middle (ADR 0072). They go down
    // once the row has come to rest on it.
    await expect
      .poll(() =>
        photograph("Photo 2 of 3").evaluate(
          (node: HTMLElement) =>
            Math.abs((node.parentElement?.scrollLeft ?? 0) - node.offsetLeft) < 1
        )
      )
      .toBe(true)
    const square = (await photograph("Photo 2 of 3").boundingBox())!
    const [x, middle] = [square.x + square.width / 2, square.y + square.height / 2]
    const fingers = (spread: number) => [
      { x: x - spread, y: middle, id: 1 },
      { x: x + spread, y: middle, id: 2 },
    ]
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: fingers(30) })
    for (const spread of [50, 70, 90]) {
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: fingers(spread),
      })
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)))
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
    const zoomed = photograph("Photo 2 of 3, zoomed")
    await expect
      .poll(() =>
        zoomed.evaluate((node) => {
          const img = node.querySelector("img")!.getBoundingClientRect()
          return {
            level: Math.round((Math.max(img.width, img.height) / node.clientWidth) * 10) / 10,
            middle: Math.abs(node.scrollLeft + node.clientWidth / 2 - node.scrollWidth / 2) <= 1,
          }
        })
      )
      .toEqual({ level: 3, middle: true })
    // One finger then pans the photograph, and the row holds still.
    const panned = await zoomed.evaluate((node) => node.scrollLeft)
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: x + 60, y: middle, id: 1 }],
    })
    for (let step = 1; step <= 6; step++) {
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: x + 60 - step * 20, y: middle, id: 1 }],
      })
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)))
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
    await expect.poll(() => zoomed.evaluate((node) => node.scrollLeft)).toBeGreaterThan(panned)
    await expect(counter).toHaveText("Photo 2 of 3")
    // A double tap takes it back to whole size.
    await page.touchscreen.tap(x, middle)
    await page.touchscreen.tap(x, middle)
    await expect(photograph("Photo 2 of 3")).toBeVisible()
  } else {
    // On a 1280 by 720 laptop the photograph's square sits at the screen's middle, with the top
    // row's 88 px kept clear under it too, larger than the 474 px a strip of thumbnails would
    // leave it. The photograph keeps its own shape inside it, with no khadi round it (ADR 0071).
    await page.setViewportSize({ width: 1280, height: 720 })
    await expect
      .poll(() =>
        photograph("Photo 1 of 3").evaluate((node) => {
          const row = node.parentElement
          const box = row?.parentElement?.getBoundingClientRect()
          const img = node.querySelector("img")?.getBoundingClientRect()
          const natural = node.querySelector("img")
          if (!row || !box || !img || !natural?.naturalWidth) return null
          return {
            square: box.width === box.height,
            middle: Math.abs(box.top + box.height / 2 - innerHeight / 2) <= 1,
            clearBelow: innerHeight - box.bottom >= 88,
            larger: box.width > 474,
            ownShape:
              Math.abs(img.width / img.height - natural.naturalWidth / natural.naturalHeight) <
              0.02,
            fills: Math.round(Math.max(img.width, img.height)) === Math.round(box.width),
            noWell: getComputedStyle(row).backgroundColor === "rgba(0, 0, 0, 0)",
          }
        })
      )
      .toEqual({
        square: true,
        middle: true,
        clearBelow: true,
        larger: true,
        ownShape: true,
        fills: true,
        noWell: true,
      })
    // Previous is disabled on the first, Next on the last; the counter follows.
    await expect(previous).toHaveAttribute("aria-disabled", "true")
    await next.click()
    await expect(counter).toHaveText("Photo 2 of 3")
    await next.click()
    await expect(counter).toHaveText("Photo 3 of 3")
    await expect(photograph("Photo 3 of 3")).toBeVisible()
    await expect(next).toHaveAttribute("aria-disabled", "true")
    await expect(previous).not.toHaveAttribute("aria-disabled")
    await previous.click()
    await expect(counter).toHaveText("Photo 2 of 3")
    // The arrow keys step through them too, and the focus stays on the photograph shown.
    await photograph("Photo 2 of 3").focus()
    await page.keyboard.press("ArrowRight")
    await expect(counter).toHaveText("Photo 3 of 3")
    await expect(photograph("Photo 3 of 3")).toBeFocused()
    await page.keyboard.press("ArrowLeft")
    await page.keyboard.press("ArrowLeft")
    await expect(counter).toHaveText("Photo 1 of 3")
    await expect(photograph("Photo 1 of 3")).toBeFocused()

    // Zoom in draws the photograph twice its size, about its middle, and its square scrolls to pan
    // it. The browser picks a wider file from the same srcset (ADR 0072).
    const zoomIn = dialog.getByRole("button", { name: "Zoom in" })
    const zoomOut = dialog.getByRole("button", { name: "Zoom out" })
    const file = (name: string) =>
      photograph(name)
        .locator("img")
        // Empty while the browser swaps files, though it still draws the one it had.
        .evaluate((img: HTMLImageElement) =>
          img.currentSrc ? Number(new URL(img.currentSrc).searchParams.get("w")) : 0
        )
    const whole = await file("Photo 1 of 3")
    await expect(zoomOut).toHaveAttribute("aria-disabled", "true")
    await zoomIn.click()
    const zoomed = photograph("Photo 1 of 3, zoomed")
    await expect
      .poll(() =>
        zoomed.evaluate((node) => {
          const img = node.querySelector("img")!.getBoundingClientRect()
          return {
            level: Math.round((Math.max(img.width, img.height) / node.clientWidth) * 10) / 10,
            middle:
              Math.abs(node.scrollLeft + node.clientWidth / 2 - node.scrollWidth / 2) <= 1 &&
              Math.abs(node.scrollTop + node.clientHeight / 2 - node.scrollHeight / 2) <= 1,
          }
        })
      )
      .toEqual({ level: 2, middle: true })
    await expect.poll(() => file("Photo 1 of 3, zoomed")).toBeGreaterThan(whole)
    await expectAccessible(page)
    // The arrow keys pan the zoomed photograph now, and step no more.
    await zoomed.focus()
    const scrolled = await zoomed.evaluate((node) => node.scrollLeft)
    await page.keyboard.press("ArrowRight")
    await expect.poll(() => zoomed.evaluate((node) => node.scrollLeft)).toBeGreaterThan(scrolled)
    await expect(counter).toHaveText("Photo 1 of 3")
    // Zoom in stops at four times, and Zoom out at whole size.
    await zoomIn.click()
    await zoomIn.click()
    await expect(zoomIn).toHaveAttribute("aria-disabled", "true")
    for (let step = 0; step < 3; step++) await zoomOut.click()
    await expect(zoomOut).toHaveAttribute("aria-disabled", "true")
    await expect(photograph("Photo 1 of 3")).toBeVisible()
    // A double click zooms to twice and keeps the point under the pointer under it. A second goes
    // back to whole size.
    const rest = (await photograph("Photo 1 of 3").locator("img").boundingBox())!
    const [x, y] = [rest.x + rest.width / 4, rest.y + rest.height / 2]
    await page.mouse.dblclick(x, y)
    await expect
      .poll(async () => {
        const img = (await zoomed.locator("img").boundingBox())!
        return [((x - img.x) / img.width).toFixed(2), ((y - img.y) / img.height).toFixed(2)]
      })
      .toEqual(["0.25", "0.50"])
    await page.mouse.dblclick(x, y)
    await expect(photograph("Photo 1 of 3")).toBeVisible()
    // Next shows the next photograph whole.
    await zoomIn.click()
    await next.click()
    await expect(counter).toHaveText("Photo 2 of 3")
    await expect(photograph("Photo 2 of 3")).toBeVisible()
    await expect(zoomOut).toHaveAttribute("aria-disabled", "true")
    await previous.click()
    await expect(counter).toHaveText("Photo 1 of 3")
  }
  await expectAccessible(page)
  await page.keyboard.press("Escape")
  await expect(dialog).toBeHidden()
  await expect(viewLarger).toBeFocused()
  // It opens on the photograph the gallery shows.
  await main.getByRole("button", { name: "Photo 2 of 3", exact: true }).click()
  await viewLarger.click()
  await expect(counter).toHaveText("Photo 2 of 3")
  await expect(photograph("Photo 2 of 3")).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(dialog).toBeHidden()
  // The photograph is a way in too, and takes the focus back when the lightbox closes.
  const photo = main.getByRole("region", { name: "Photos" }).getByRole("button").first()
  await expect(photo).toHaveAccessibleName(/^View larger: /)
  await photo.click()
  await expect(dialog).toBeVisible()
  await expect(counter).toHaveText("Photo 1 of 3")
  await page.keyboard.press("Escape")
  await expect(dialog).toBeHidden()
  await expect(photo).toBeFocused()
})

test("a piece with one photograph opens it larger from View larger and from the photograph, with no place, dots or arrows, and zooms it", async ({
  page,
  isMobile,
}) => {
  await page.goto("/products/lord-krishna-wall-art")
  const main = page.getByRole("main")
  await expect(main.getByRole("region", { name: "Photos" })).toHaveCount(0)
  // The photograph fills a square well, cropped; the lightbox shows it whole (ADR 0070).
  const photo = main.getByRole("button", { name: "View larger: Lord Krishna Wall Art" })
  const well = (await photo.boundingBox())!
  expect(well.height).toBeCloseTo(well.width, 0)
  await expect(photo.locator("img")).toHaveCSS("object-fit", "cover")
  const viewLarger = main.getByRole("button", { name: "View larger", exact: true })
  await viewLarger.click()
  const dialog = page.getByRole("dialog", { name: "Lord Krishna Wall Art" })
  await expect(dialog.getByRole("button", { name: "Close", exact: true })).toBeFocused()
  await expect(dialog.getByRole("region", { name: "Photo 1 of 1", exact: true })).toBeVisible()
  await expect(dialog.locator("img")).toHaveCSS("object-fit", "contain")
  // In its own shape, with no khadi round it, and as tall as its square, since it is taller than
  // wide (ADR 0071).
  await expect
    .poll(() =>
      dialog.locator("img").evaluate((img: HTMLImageElement) => {
        const box = img.getBoundingClientRect()
        const square = img.closest('[role="region"]')?.parentElement?.parentElement
        const side = square?.getBoundingClientRect().height ?? 0
        const natural = img.naturalWidth / img.naturalHeight
        return {
          ownShape: img.naturalWidth > 0 && Math.abs(box.width / box.height - natural) < 0.02,
          fills: Math.round(box.height) === Math.round(side),
        }
      })
    )
    .toEqual({ ownShape: true, fills: true })
  // Nothing to step to: no place, no dots and no arrows, at any width. Close is its one button on a
  // phone, and Zoom out and Zoom in join it from 768 px.
  await expect(dialog.getByRole("status")).toHaveCount(0)
  await expect(dialog.getByRole("button")).toHaveCount(isMobile ? 1 : 3)
  // It zooms as any photograph does: twice as tall as its square, which pans it (ADR 0072).
  const square = dialog.getByRole("region", { name: "Photo 1 of 1", exact: true })
  const box = (await square.boundingBox())!
  if (isMobile) {
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
  } else {
    await dialog.getByRole("button", { name: "Zoom in" }).click()
  }
  const zoomed = dialog.getByRole("region", { name: "Photo 1 of 1, zoomed", exact: true })
  await expect
    .poll(() =>
      zoomed.evaluate(
        (node) =>
          Math.round(node.querySelector("img")!.getBoundingClientRect().height) ===
            node.clientHeight * 2 && node.scrollHeight > node.clientHeight
      )
    )
    .toBe(true)
  if (!isMobile) {
    await dialog.getByRole("button", { name: "Zoom out" }).click()
    await expect(square).toBeVisible()
  }
  // axe reads the colours as drawn, so it waits for the lightbox's 280 ms fade to end.
  await page.evaluate(() => Promise.allSettled(document.getAnimations().map((a) => a.finished)))
  await expectAccessible(page)
  await page.keyboard.press("Escape")
  await expect(dialog).toBeHidden()
  await expect(viewLarger).toBeFocused()
  // The photograph is a way in too, and takes the focus back.
  await photo.click()
  await expect(dialog).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(dialog).toBeHidden()
  await expect(photo).toBeFocused()
})

test("from 1024 px the buy column stands beside the gallery, 24 px under the screen's top at 1440 × 900, and scrolls with the page at 1280 × 800", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "the buy column is beside the gallery from 1024 px")
  // The old case above holds it 24 px under the header's pinned row, which slice 23 brings.
  // Until then the column stops 24 px under the top of the screen.
  const main = page.getByRole("main")
  const title = main.getByRole("heading", { level: 1 })
  const stuck = () =>
    title.evaluate((heading) => {
      for (let box = heading.parentElement; box; box = box.parentElement) {
        if (getComputedStyle(box).position === "sticky") return box.getBoundingClientRect().top
      }
      return null
    })
  for (const [width, height, sticks] of [
    [1440, 900, true],
    [1280, 800, false],
  ] as const) {
    await page.setViewportSize({ width, height })
    await page.goto(DIARY)
    const photos = main.getByRole("region", { name: "Photos" })
    await expect(photos).toBeVisible()
    const row = (await photos.boundingBox())!
    const words = (await title.boundingBox())!
    expect(words.x).toBeGreaterThan(row.x + row.width)
    expect(words.y).toBeCloseTo(row.y, 0)
    // The gallery takes 6 of the 12 columns at both widths: at 1440 its square is 558 px, beside
    // the thumbnails' column (ADR 0070).
    if (width === 1440) {
      expect(row.width).toBeCloseTo(558, 0)
      expect(row.height).toBeCloseTo(558, 0)
    }
    await page.evaluate(() => window.scrollTo(0, 400))
    if (sticks) await expect.poll(stuck).toBeCloseTo(24, 0)
    else expect(await stuck()).toBeNull()
  }
})

/** The four newest pieces in Home and living after the diary, in the stall's order. */
const DIARY_SIMILAR = [
  "Bird Motif Lidded Basket",
  "Black & White Fish Pattern Teapot",
  "Blue Accent Lidded Basket",
  "Black Accent Square Lidded Basket",
]

test("Similar pieces close a piece's page with the newest others of its kind, two by two on a phone and four across from 768 px, every photograph lazy", async ({
  page,
  isMobile,
}) => {
  await page.goto(DIARY)
  const main = page.getByRole("main")
  const similar = main.getByRole("region", { name: "Similar pieces" })
  await expect(similar.getByRole("heading", { level: 2 })).toHaveText("Similar pieces")
  // Every piece at every width: two by two on a phone, four across from 768 px (ADR 0073).
  await expect(similar.getByRole("heading", { level: 3 })).toHaveText(DIARY_SIMILAR)
  await expectCardsPerRow(similar.getByRole("article"), isMobile ? 2 : 4)
  // The row comes after the piece's story, below the first screen, so its photographs wait.
  const about = main.getByRole("region", { name: "About this piece" })
  const [story, row] = [(await about.boundingBox())!, (await similar.boundingBox())!]
  expect(row.y).toBeGreaterThan(story.y + story.height)
  expect(row.y).toBeGreaterThan(page.viewportSize()!.height)
  const photos = similar.locator("img")
  for (const photo of await photos.all()) {
    await expect(photo).toHaveAttribute("loading", "lazy")
    await expect(photo).not.toHaveAttribute("fetchpriority")
  }
  // Once the row is in view, every card loads its photograph.
  await similar.scrollIntoViewIfNeeded()
  const loaded = () =>
    photos.evaluateAll((all) => all.map((img) => (img as HTMLImageElement).naturalWidth > 0))
  await expect.poll(loaded).toEqual([true, true, true, true])
  if (!isMobile) {
    // At 1440 × 900 the buy column stays in view while the gallery and the story scroll, and it
    // stops above the row: it never stands over a card.
    await page.setViewportSize({ width: 1440, height: 900 })
    await similar.scrollIntoViewIfNeeded()
    const column = main.getByRole("heading", { level: 1 }).locator("..")
    const [buy, cards] = [(await column.boundingBox())!, (await similar.boundingBox())!]
    expect(buy.y + buy.height).toBeLessThanOrEqual(cards.y)
  }
  await expectNoOverflow(page)
  await expectAccessible(page)
})

/**
 * Waits until React owns an element. Until the page has hydrated, a press on a form's button posts
 * the form as a plain one, with no waiting state. React keeps an element's props under a key of
 * its own once it has hydrated the element.
 */
async function waitForHydration(element: Locator) {
  const owned = () =>
    element.evaluate((node) => Object.keys(node).some((key) => key.startsWith("__reactProps$")))
  await expect.poll(owned).toBe(true)
}

test("Add to bag says Adding while the stall answers, takes two presses as one piece, and says why a piece can't go in", async ({
  page,
  isMobile,
}) => {
  await page.goto(DIARY)
  const main = page.getByRole("main")
  const banner = page.getByRole("banner")
  const add = main.getByRole("button", { name: "Add to bag", exact: true })
  await waitForHydration(add)

  // The press's request waits here until the test has read the waiting state.
  const posts: string[] = []
  let answer = () => {}
  const held = new Promise<void>((resolve) => (answer = resolve))
  await page.route(DIARY, async (route) => {
    if (route.request().method() === "POST") {
      posts.push(route.request().url())
      await held
    }
    await route.fallback()
  })
  await add.click()
  // On a phone the buy bar's button says it too (ADR 0080).
  const adding = main.getByRole("button", { name: "Adding" })
  await expect(adding).toHaveCount(isMobile ? 2 : 1)
  for (const button of await adding.all()) await expect(button).toHaveAttribute("aria-busy", "true")
  // A second press while the first is on its way sends nothing.
  await adding.first().click()
  answer()
  await keepBrowsing(page)
  await expect(banner.getByRole("link", { name: "Bag, 1 piece" })).toBeVisible()
  await expect(add).not.toHaveAttribute("aria-busy")
  expect(posts).toHaveLength(1)
  await page.unroute(DIARY)

  // A piece the stall doesn't sell goes into no bag, and the buy row says so where it was pressed.
  await main
    .locator('input[name="variant"]')
    .evaluate((input: HTMLInputElement) => (input.value = "variant_01NOSUCHPIECE"))
  await add.click()
  const refusal = main.getByRole("status").filter({ hasText: "This piece is no longer available." })
  await expect(refusal).toBeVisible()
  await expect(banner.getByRole("link", { name: "Bag, 1 piece" })).toBeVisible()
  await expectNoOverflow(page)
  await expectAccessible(page)
})

/**
 * A tab's buy row: Add to bag while the stall has more, and View bag once the bag holds it all. On
 * a phone the buy bar holds "Add to bag, ₹…" and a View bag of its own, after the row's.
 */
const buyRow = (page: Page) => ({
  add: page.getByRole("main").getByRole("button", { name: "Add to bag", exact: true }),
  viewBag: page.getByRole("main").getByRole("link", { name: "View bag" }).first(),
})

/** The drawer each add opens: from the right from 768 px, and from the foot on a phone. */
const addedDrawer = (page: Page) => page.getByRole("dialog", { name: "Added to your bag" })

/** Closes the drawer an add opened, by Keep browsing. While it is open, the page under it is hidden. */
async function keepBrowsing(page: Page) {
  const drawer = addedDrawer(page)
  await drawer.getByRole("button", { name: "Keep browsing" }).click()
  await expect(drawer).toBeHidden()
}

test("Add to bag turns to View bag once the bag holds all the stall has, and an older tab's press is refused", async ({
  page,
  context,
}) => {
  // The diary is a batch of three in the seed, and a bag holds none of them back for itself. A
  // second tab of the same shopper opens it first and still offers it after the bag is full.
  const older = await context.newPage()
  await older.goto(DIARY)
  await page.goto(DIARY)
  const main = page.getByRole("main")
  const banner = page.getByRole("banner")
  const { add, viewBag } = buyRow(page)
  await waitForHydration(add)

  for (const name of ["Bag, 1 piece", "Bag, 2 pieces", "Bag, 3 pieces"]) {
    await add.click()
    await keepBrowsing(page)
    await expect(banner.getByRole("link", { name })).toBeVisible()
  }
  // The bag holds all three: the button is now an outline View bag link, and the drawer gave the
  // focus to it as it closed.
  await expect(viewBag).toBeFocused()
  await expect(viewBag).toHaveAttribute("href", "/bag")
  await expect(add).toHaveCount(0)
  await expect(main.getByText("in your bag")).toHaveCount(0)
  await expectAccessible(page)
  // The server draws it, from the bag and the stock it reads at each request.
  await page.reload()
  await expect(viewBag).toBeVisible()
  await expect(add).toHaveCount(0)

  // The older tab's press asks for a fourth, so the stall refuses it, in words written for a
  // shopper, and its buy row turns to View bag too.
  const row = buyRow(older)
  await waitForHydration(row.add)
  await row.add.click()
  const refusal = older
    .getByRole("main")
    .getByRole("status")
    .filter({ hasText: "We don't have that many of this piece. Try a smaller number." })
  await expect(refusal).toBeVisible()
  await expect(row.viewBag).toBeFocused()
  await expect(row.add).toHaveCount(0)
  await expectAccessible(older)
})

/** The buy row's quantity: its pill, minus and plus, and the quantity said between them. */
const quantityOf = (page: Page) => {
  const group = page.getByRole("main").getByRole("group", { name: "Quantity", exact: true })
  return {
    group,
    minus: group.getByRole("button", { name: "Decrease quantity" }),
    plus: group.getByRole("button", { name: "Increase quantity" }),
    shown: group.getByRole("status"),
  }
}

test("a batch piece takes a quantity before Add to bag, stopped at one and at what the stall can still add", async ({
  page,
}) => {
  // The diary is a batch of three in the seed. The quantity starts at one, and nothing beside the
  // pill repeats the stock line's count.
  await page.goto(DIARY)
  const banner = page.getByRole("banner")
  const { group, minus, plus, shown } = quantityOf(page)
  const { add, viewBag } = buyRow(page)
  await waitForHydration(add)
  const posts: string[] = []
  page.on("request", (request) => {
    if (request.method() === "POST") posts.push(request.url())
  })
  await expect(shown).toHaveText("Quantity 1")
  await expect(minus).toHaveAttribute("aria-disabled", "true")
  await expect(group.locator("..")).not.toContainText("available")

  // Plus stops at three and says why. A press at the stop changes nothing (Playwright presses a
  // stopped button only when forced), and a step posts nothing.
  await plus.click()
  await expect(shown).toHaveText("Quantity 2")
  await plus.click()
  await expect(shown).toHaveText("Quantity 3")
  await expect(plus).toHaveAttribute("aria-disabled", "true")
  await expect(plus).toHaveAccessibleDescription("No more available")
  await plus.click({ force: true })
  await expect(shown).toHaveText("Quantity 3")
  expect(posts).toHaveLength(0)
  await expectAccessible(page)
  await expectNoOverflow(page)

  // One goes in, and the quantity starts at one again. Now the words say why the stop is lower.
  await minus.click()
  await minus.click()
  await add.click()
  await keepBrowsing(page)
  await expect(banner.getByRole("link", { name: "Bag, 1 piece" })).toBeVisible()
  await expect(shown).toHaveText("Quantity 1")
  await expect(group.locator("..")).toContainText("2 more available. Your bag holds 1.")
  await expectAccessible(page)
  await plus.click()
  await expect(plus).toHaveAccessibleDescription("No more available. Your bag holds 1.")

  // Two go in with one press, so the bag holds all three and the row turns to View bag.
  await add.click()
  await expect(addedDrawer(page)).toContainText("Quantity 3")
  await keepBrowsing(page)
  await expect(banner.getByRole("link", { name: "Bag, 3 pieces" })).toBeVisible()
  await expect(viewBag).toBeFocused()
  await expect(group).toHaveCount(0)
  expect(posts).toHaveLength(2)
})

test("Add to bag opens the drawer, from the right from 768 px and from the foot on a phone, which confirms the add and gives the focus back", async ({
  page,
  isMobile,
}) => {
  // The diary is a batch of three at ₹750 in the seed. Two go in with the first press.
  await page.goto(DIARY)
  const { add, viewBag } = buyRow(page)
  await waitForHydration(add)
  await quantityOf(page).plus.click()
  await add.click()

  // Only what confirms the add: the line as the bag now holds it, the bag's subtotal with its
  // count, and the three ways on. Nothing in it changes the bag.
  const drawer = addedDrawer(page)
  await expect(drawer.getByRole("heading", { level: 2, name: "Added to your bag" })).toBeFocused()
  await expect(drawer).toContainText("Sky Blue Floral Diary")
  await expect(drawer).toContainText("Quantity 2")
  await expect(drawer.locator("dl")).toHaveText("Bag subtotal, 2 pieces₹1,500")
  // Not signed in, Checkout goes to Sign in, which returns to the checkout (ADR 0092).
  await expect(drawer.getByRole("link", { name: "Checkout" })).toHaveAttribute(
    "href",
    "/login?next=%2Fcheckout"
  )
  await expect(drawer.getByRole("link", { name: "View bag" })).toHaveAttribute("href", "/bag")
  await expect(drawer.getByRole("button", { name: /Remove|Decrease|Increase/ })).toHaveCount(0)
  // The whole phrase, said once the drawer has opened.
  await expect(drawer.getByRole("status")).toHaveText("Added. Subtotal ₹1,500.")
  // From 768 px a drawer from the right, the screen's full height and 440 px wide. On a phone a
  // sheet from the foot, the screen's width, with a grabber at its top that a screen reader skips.
  const viewport = page.viewportSize()!
  const box = (await drawer.boundingBox())!
  const grabber = drawer.locator("[data-slot=sheet-grabber]")
  if (isMobile) {
    expect(box.width).toBe(viewport.width)
    expect(box.x).toBe(0)
    expect(box.y + box.height).toBeCloseTo(viewport.height, 0)
    await expect(grabber).toBeVisible()
    await expect(grabber).toHaveAttribute("aria-hidden", "true")
  } else {
    expect(box.width).toBe(440)
    expect(box.x + box.width).toBeCloseTo(viewport.width, 0)
    expect(box.height).toBeCloseTo(viewport.height, 0)
    await expect(grabber).toHaveCount(0)
  }
  await expect(drawer.getByRole("button", { name: "Keep browsing" })).toBeInViewport()
  await expectAccessible(page)
  await expectNoOverflow(page)

  // Keep browsing closes it and gives the focus back to Add to bag, since the stall has one more.
  await keepBrowsing(page)
  await expect(add).toBeFocused()
  await expect(page.getByRole("banner").getByRole("link", { name: "Bag, 2 pieces" })).toBeVisible()

  // The next add opens it again. The bag now holds all three, so Close gives the focus to View bag,
  // which took the button's place behind the drawer.
  await add.click()
  await expect(drawer.locator("dl")).toHaveText("Bag subtotal, 3 pieces₹2,250")
  await drawer.getByRole("button", { name: "Close bag" }).click()
  await expect(drawer).toBeHidden()
  await expect(viewBag).toBeFocused()
})

test("with the page's scripts off, the row shows no quantity, and Add to bag adds one", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ baseURL, javaScriptEnabled: false })
  const page = await context.newPage()
  await page.goto(DIARY)
  // Minus and plus need the page's scripts, so the row is Add to bag alone, as for a piece that
  // goes in once. A plain form on the bag page changes the quantity.
  await expect(page.getByRole("main").getByText("3 left in this batch")).toBeVisible()
  await expect(quantityOf(page).group).toBeHidden()
  // Without a script the page that answers the post can't show what the bag holds (Issue 185,
  // item 2), and the header's count streams in by a script. The bag page, drawn whole on the
  // server, shows the one piece.
  await Promise.all([page.waitForEvent("load"), buyRow(page).add.click()])
  await page.goto("/bag")
  const line = page.getByRole("main").getByRole("listitem").filter({ hasText: "Sky Blue Floral" })
  await expect(line).toContainText("Quantity 1")
  await context.close()
})

/** A piece's buy bar on a phone: Add to bag with the price, or View bag (ADR 0080). */
const pieceBar = (page: Page) => page.locator('[data-buy-bar="piece"]')

// The old first bar case on a piece of one variant, which has no line over its button (ADR 0080).
test("on a phone the buy bar pins Add to bag and the price to the first screen, adds the piece and takes the focus back as the drawer closes; from 768px there is none", async ({
  page,
  isMobile,
}) => {
  const bar = pieceBar(page)
  if (!isMobile) {
    await page.goto(IVORY_SAREE)
    await expect(buyRow(page).add).toBeVisible()
    await expect(bar).toBeHidden()
    await expectNoBarRoom(page)
    return
  }
  for (const viewport of [
    { width: 360, height: 800 },
    { width: 390, height: 844 },
    { width: 360, height: 740 },
  ]) {
    await page.setViewportSize(viewport)
    await page.goto(IVORY_SAREE)
    await expect(bar.getByRole("button", { name: "Add to bag, ₹4,800" })).toBeVisible()
    const box = (await bar.boundingBox())!
    expect(box.y).toBeGreaterThanOrEqual(0)
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height + 0.5)
    await expectBarReserved(page, bar, 76)
  }
  await expectNoOverflow(page)
  await expectAccessible(page)

  // The bar's button is in the buy row's form: the piece goes in, the drawer confirms it, and the
  // bar is hidden while the drawer is open. As it closes, the focus goes back to the bar.
  await bar.getByRole("button", { name: "Add to bag, ₹4,800" }).click()
  const drawer = addedDrawer(page)
  await expect(drawer).toContainText("Ivory Bird & Lotus Garden Saree")
  await expect(bar).toBeHidden()
  await drawer.getByRole("button", { name: "Close bag" }).click()
  await expect(drawer).toBeHidden()
  await expect(bar).toBeVisible()
  await expect(bar.locator("a[href], button")).toBeFocused()
  await expect(page.getByRole("banner").getByRole("link", { name: /^Bag/ })).toHaveAccessibleName(
    /1 piece/
  )
})

// The old enlarged-text bar case on a piece of one variant and on a batch, whose quantity is one
// more control to walk past (ADR 0080). At 200 % the header runs 32 px wider than a phone (Issue
// 137, item 4), and the phone's browser widens its layout to fit, so the bar's foot meets the
// layout's foot, not the screen's. Until that fix the page's end is read at 150 %, and the case
// reads the bar's own box, not the page's overflow.
test("on a phone with the text enlarged, no focused control is entirely behind the buy bar, and the page's end scrolls clear of it", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "the bar is a phone's (ADR 0080)")
  for (const path of [IVORY_SAREE, DIARY]) {
    for (const percent of [150, 200]) {
      await test.step(`${path} at ${percent} %`, async () => {
        await page.goto(path)
        await waitForStreamedSections(page)
        await enlargeText(page, percent)
        const bar = pieceBar(page)
        await expect(bar.getByRole("button", { name: /^Add to bag, ₹/ })).toBeVisible()
        const box = (await bar.boundingBox())!
        expect(box.x).toBe(0)
        expect(box.width).toBe(page.viewportSize()!.width)
        // The button's words wrap inside its pill.
        await expectTextInsideBoxes(page, bar)
        await expectFocusNeverBehindBar(page, bar)
        if (percent === 150) await expectPageEndClearOfBar(page, bar)
      })
    }
  }
})
