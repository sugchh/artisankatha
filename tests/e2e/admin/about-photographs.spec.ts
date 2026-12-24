import { expect, test, type APIRequestContext, type Page } from "@playwright/test"

import { adminApi, signInToAdmin, type AdminApi } from "../admin-api"
import { enlargeText, expectTextInsideBoxes, waitForStreamedSections } from "../browse/checks"
import { forgetAbout, saveAbout, sixPhotographs } from "../stack/about"
import { STOREFRONT } from "../stack/addresses"
import { adminsDrawing, differences, storesDrawing } from "./about-drawings"
import { expectAdminAccessible, expectNoSidewaysScroll } from "./checks"
import { PIXEL_PNG } from "./listing-details"

// The operator chooses About's six photographs in Admin (ADR 0175): a piece's or an upload, their
// order and their alt text. A case that saves a version leaves the release's words saved, as every
// case of About's does.

const EDITOR = "/app/settings/about"

/** A photograph on the page, or an empty frame, by its place among the six. */
const photographAt = (page: Page, n: number) =>
  page.getByRole("tabpanel").getByRole("button", { name: `Photograph ${n}, ` })

/** What a press on a photograph opens. */
const popoverOf = (page: Page, n: number) =>
  page.getByRole("dialog", { name: `Photograph ${n}`, exact: true })
const altTextOf = (page: Page, n: number) =>
  popoverOf(page, n).getByRole("textbox", { name: "Alt text" })

const pickerOf = (page: Page) => page.getByRole("dialog", { name: "Choose a photograph" })
const searchOf = (page: Page) => pickerOf(page).getByRole("textbox", { name: "Search pieces" })
const tilesOf = (page: Page) => pickerOf(page).getByRole("listitem").getByRole("button")
const pagerButton = (page: Page, name: "Previous" | "Next") =>
  pickerOf(page).getByRole("button", { name })

const saveButton = (page: Page) => page.getByRole("button", { name: "Save", exact: true })

/** What Admin says in a corner of the page, which goes once it is read. */
const says = (page: Page, sentence: string) => page.getByText(sentence, { exact: true })

/** Opens the editor on six photographs of the seed's, and answers them. */
async function openEditor(page: Page, request: APIRequestContext) {
  const { photographs } = await saveAbout(await adminApi(request))
  await signInToAdmin(page)
  await page.goto(EDITOR)
  await expect(photographAt(page, 6)).toBeVisible()
  return photographs
}

/** Opens the picker for one of the six, with its first pieces there. */
async function openPicker(page: Page, n: number) {
  await photographAt(page, n).click()
  await popoverOf(page, n).getByRole("button", { name: "Replace" }).click()
  await expect(searchOf(page)).toBeFocused()
  await expect(tilesOf(page).first()).toBeVisible()
}

/** Chooses a file as the operator does, from what the Upload button opens. */
async function upload(page: Page, file: { name: string; mimeType: string; buffer: Buffer }) {
  const chooser = page.waitForEvent("filechooser")
  await pickerOf(page).getByRole("button", { name: "Upload" }).click()
  await (await chooser).setFiles(file)
}

type Piece = Readonly<{
  id: string
  title: string
  created_at: string
  images: readonly { id: string; url: string }[]
}>

/** The store's pieces that Medusa answers for a search, or all of them. */
async function piecesOf(api: AdminApi, search = "") {
  const { products } = (await api.get(
    `/admin/products?limit=500&q=${search}&fields=title,created_at,images.id,images.url`
  )) as { products: Piece[] }
  return products
}

/** The alt text a photograph has on its own piece, as the piece's facts hold it. */
async function altTextOnPiece(api: AdminApi, address: string) {
  const piece = (await piecesOf(api)).find(({ images }) =>
    images.some(({ url }) => url === address)
  )
  const image = piece!.images.find(({ url }) => url === address)!
  const { details } = (await api.get(`/admin/products/${piece!.id}/details`)) as {
    details: { image_notes: { image_id: string; alt: string }[] }
  }
  return details.image_notes.find(({ image_id }) => image_id === image.id)!.alt
}

/** The address of the photograph on a tile, or on the page. */
const addressOn = async (box: ReturnType<typeof photographAt>) =>
  (await box.locator("img").getAttribute("src"))!

/** The store's About shows these six in their order, each from its file, in a page that it answers. */
async function expectOnTheStore(page: Page, six: readonly { url: string; alt: string }[]) {
  const shopper = await page.context().newPage()
  await shopper.goto(`${STOREFRONT}/about`)
  await waitForStreamedSections(shopper)
  const shown = shopper.getByRole("main").getByRole("img")
  await expect(shown).toHaveCount(6)
  for (const [at, { url, alt }] of six.entries()) {
    await expect(shown.nth(at)).toHaveAccessibleName(alt)
    const address = new URL((await shown.nth(at).getAttribute("src"))!, STOREFRONT)
    expect(address.searchParams.get("url")).toBe(url)
    await shown.nth(at).scrollIntoViewIfNeeded()
    await expect
      .poll(() => shown.nth(at).evaluate((photo: HTMLImageElement) => photo.naturalWidth))
      .toBeGreaterThan(0)
  }
  return shopper
}

/** Every page of pieces the picker asks Medusa for from here on: what it searches for, and which. */
function asksOf(page: Page) {
  const asked: { search: string; limit: string | null; offset: string }[] = []
  page.on("request", (request) => {
    const { pathname, searchParams } = new URL(request.url())
    if (pathname !== "/admin/products") return
    asked.push({
      search: searchParams.get("q") ?? "",
      limit: searchParams.get("limit"),
      offset: searchParams.get("offset") ?? "0",
    })
  })
  return asked
}

test("before the first save the operator chooses six photographs, saves, and the store shows them in their order", async ({
  page,
  request,
}) => {
  const api = await adminApi(request)
  await forgetAbout(api)
  try {
    await signInToAdmin(page)
    await page.goto(EDITOR)
    await expect(photographAt(page, 1)).toHaveAccessibleName("Photograph 1, empty")
    const chosen: { url: string; alt: string }[] = []
    /** Presses a tile, and sees it in its frame under the alt text of its piece. */
    const choose = async (n: number, tile: number) => {
      const url = await addressOn(tilesOf(page).nth(tile))
      const alt = await altTextOnPiece(api, url)
      await tilesOf(page).nth(tile).click()
      await expect(pickerOf(page)).toBeHidden()
      await expect(photographAt(page, n)).toHaveAccessibleName(`Photograph ${n}, ${alt}`)
      await expect(photographAt(page, n)).toBeFocused()
      expect(alt).not.toBe("")
      chosen.push({ url, alt })
    }

    await openPicker(page, 1)
    await choose(1, 0)
    await openPicker(page, 2)
    await choose(2, 4)
    // A piece's from the second page.
    await openPicker(page, 3)
    await pagerButton(page, "Next").click()
    await expect(pickerOf(page).getByText(/^2 of \d+ pages$/)).toBeVisible()
    await expect(pickerOf(page).getByRole("list")).toHaveAttribute("aria-busy", "false")
    await choose(3, 1)
    // One found by its piece's name.
    await openPicker(page, 4)
    await searchOf(page).fill("dokra")
    await expect(tilesOf(page).first()).toContainText(/dokra/i)
    await choose(4, 2)
    // The first one again, in a second frame.
    await openPicker(page, 5)
    await choose(5, 0)
    expect(chosen[4]).toEqual(chosen[0])
    // And one of the operator's own, whose alt text they write.
    await openPicker(page, 6)
    const buffer = await (await request.get(chosen[1]!.url)).body()
    await upload(page, { name: "The Stall.webp", mimeType: "image/webp", buffer })
    await expect(pickerOf(page)).toBeHidden()
    await expect(photographAt(page, 6)).toHaveAccessibleName("Photograph 6, no alt text")
    const uploaded = await addressOn(photographAt(page, 6))
    expect(uploaded).toMatch(/\/static\/\d+-the-stall\.webp$/)
    await photographAt(page, 6).click()
    await altTextOf(page, 6).fill("The stall in Kolkata")
    chosen.push({ url: uploaded, alt: "The stall in Kolkata" })

    await saveButton(page).click()
    await expect(says(page, "The About page is saved")).toBeVisible()

    const shopper = await expectOnTheStore(page, chosen)
    for (const screen of ["Laptop", "Phone"] as const) {
      const store = await storesDrawing(shopper, screen)
      expect(differences(store, await adminsDrawing(page, screen))).toEqual([])
    }
  } finally {
    await saveAbout(api)
  }
})

test("the picker shows 12 pieces at a time, the newest first, and asks for more only at a turn of the page", async ({
  page,
  request,
}) => {
  const api = await adminApi(request)
  const [first] = await openEditor(page, request)
  // Pieces that are imported together share the moment they were made, and each still has its place.
  const { created } = (await api.post("/admin/products/batch", {
    create: Array.from({ length: 30 }, (_, n) => ({
      title: `One of an import, ${n}`,
      status: "draft",
      images: [{ url: `${first!.url}#${n}` }],
      options: [{ title: "Size", values: ["One"] }],
      variants: [{ title: "One", options: { Size: "One" }, prices: [] }],
    })),
  })) as { created: Piece[] }
  try {
    expect(new Set(created.map(({ created_at }) => created_at)).size).toBeLessThan(5)
    const pieces = (await piecesOf(api)).filter(({ images }) => images[0])
    const pieceOf = new Map(pieces.flatMap((piece) => piece.images.map(({ url }) => [url, piece])))
    const asked = asksOf(page)
    await openPicker(page, 1)
    const picker = pickerOf(page)
    await expect(pagerButton(page, "Previous")).toBeDisabled()

    const pages = Number(
      /^1 of (\d+) pages$/.exec(await picker.getByText(/^1 of \d+ pages$/).innerText())![1]
    )
    expect(pages).toBeGreaterThan(3)
    const seen: { url: string; made: string }[] = []
    for (let at = 1; at <= pages; at += 1) {
      if (at > 1) await pagerButton(page, "Next").click()
      await expect(picker.getByText(`${at} of ${pages} pages`)).toBeVisible()
      await expect(picker.getByRole("list")).toHaveAttribute("aria-busy", "false")
      const urls = await tilesOf(page).evaluateAll((tiles) =>
        tiles.map((tile) => tile.querySelector("img")!.getAttribute("src")!)
      )
      const onPage = new Set(urls.map((url) => pieceOf.get(url)!))
      expect(onPage.size).toBeLessThanOrEqual(12)
      if (at === 1) expect(onPage.size).toBeGreaterThan(1)
      seen.push(...urls.map((url) => ({ url, made: pieceOf.get(url)!.created_at })))
      expect(asked).toHaveLength(at)
    }
    await expect(pagerButton(page, "Next")).toBeDisabled()
    expect(asked).toEqual(
      Array.from({ length: pages }, (_, at) => ({ search: "", limit: "12", offset: `${at * 12}` }))
    )
    // Every photograph of every piece, each once, and the newest piece's first, to the second.
    expect(seen.map(({ url }) => url).sort()).toEqual([...pieceOf.keys()].sort())
    const made = seen.map(({ made }) => made.slice(0, "2026-12-24T01:49:49".length))
    expect(made).toEqual([...made].sort().reverse())

    // Pressed faster than the pages come, Next still stops at the last one.
    for (let at = 1; at < pages; at += 1) await pagerButton(page, "Previous").click()
    await expect(pagerButton(page, "Previous")).toBeDisabled()
    await page.route("**/admin/products?*", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 200))
      await route.continue()
    })
    await pagerButton(page, "Next").focus()
    for (let press = 0; press < pages * 2; press += 1) await page.keyboard.press("Enter")
    await expect(picker.getByText(`${pages} of ${pages} pages`)).toBeVisible()
    await expect(picker.getByRole("list")).toHaveAttribute("aria-busy", "false")
    await expect(tilesOf(page).first()).toBeVisible()
  } finally {
    await api.post("/admin/products/batch", { delete: created.map(({ id }) => id) })
  }
})

test("a search asks once the typing stops, starts at its first page, and a late answer replaces no newer one", async ({
  page,
  request,
}) => {
  const api = await adminApi(request)
  const found = async (search: string) =>
    (await piecesOf(api, search)).flatMap(({ images }) => images.map(({ url }) => url)).sort()
  const kantha = await piecesOf(api, "kantha")
  expect(kantha.length).toBeGreaterThan(12)
  await openEditor(page, request)
  await openPicker(page, 2)
  const picker = pickerOf(page)
  await pagerButton(page, "Next").click()
  await expect(picker.getByText(/^2 of \d+ pages$/)).toBeVisible()

  const asked = asksOf(page)
  await searchOf(page).pressSequentially("kantha", { delay: 40 })
  const pages = Math.ceil(kantha.length / 12)
  await expect(picker.getByText(`1 of ${pages} pages`)).toBeVisible()
  await expect(picker.getByText(`${kantha.length} pieces`)).toBeVisible()
  expect(asked).toEqual([{ search: "kantha", limit: "12", offset: "0" }])

  const shown = () =>
    tilesOf(page).evaluateAll((tiles) =>
      tiles.map((tile) => tile.querySelector("img")!.getAttribute("src")!).sort()
    )
  // The answer to a search that was typed over comes after the newer one's, and changes nothing.
  let letGo = () => {}
  const held = new Promise<void>((resolve) => (letGo = resolve))
  await page.route("**/admin/products?*q=chhau*", async (route) => {
    await held
    await route.continue()
  })
  await searchOf(page).fill("chhau")
  await expect.poll(() => asked.at(-1)?.search).toBe("chhau")
  await expect(pagerButton(page, "Next")).toHaveCount(0)
  await searchOf(page).fill("diary")
  const diaries = await found("diary")
  await expect.poll(shown).toEqual(diaries)
  const late = page.waitForResponse("**/admin/products?*q=chhau*")
  letGo()
  await (await late).finished()
  await page.waitForTimeout(200)
  expect(await shown()).toEqual(diaries)

  await searchOf(page).fill("no such piece")
  await expect(picker.getByText("No piece has that name.")).toBeVisible()
  await expect(tilesOf(page)).toHaveCount(0)
  await expect(pagerButton(page, "Next")).toBeDisabled()
  await expectAdminAccessible(page)
  await searchOf(page).fill("")
  await expect(picker.getByText(/^1 of \d+ pages$/)).toBeVisible()
  await expect(tilesOf(page).first()).toBeVisible()

  await page.keyboard.press("Escape")
  await expect(picker).toBeHidden()
  await expect(photographAt(page, 2)).toBeFocused()
  await expect(saveButton(page)).toBeDisabled()
})

test("a load of the pieces that fails says so, and Try again brings them", async ({
  page,
  request,
}) => {
  await openEditor(page, request)
  const route = "**/admin/products?*"
  await page.route(route, (request) => request.fulfill({ status: 500, json: {} }))
  await photographAt(page, 1).click()
  await popoverOf(page, 1).getByRole("button", { name: "Replace" }).click()
  const picker = pickerOf(page)
  await expect(picker.getByRole("status")).toHaveText("Loading the pieces")
  await expect(picker.getByRole("alert")).toHaveText("The pieces didn't load.")
  await expectAdminAccessible(page)
  await page.unroute(route)
  await picker.getByRole("button", { name: "Try again" }).click()
  await expect(tilesOf(page).first()).toBeVisible()
  await expect(picker.getByRole("alert")).toHaveCount(0)
})

test("the alt text is changed on About alone, and the piece keeps its own", async ({
  page,
  request,
}) => {
  const api = await adminApi(request)
  const [first, ...rest] = await openEditor(page, request)
  const own = await altTextOnPiece(api, first!.url)
  try {
    await photographAt(page, 1).click()
    await expect(altTextOf(page, 1)).toHaveValue(first!.alt)
    await expect(altTextOf(page, 1)).toBeFocused()
    // It is one line, and it stops at its limit.
    await altTextOf(page, 1).fill("One\n\nand two")
    await expect(altTextOf(page, 1)).toHaveValue("One and two")
    await altTextOf(page, 1).fill("a".repeat(290))
    await page.keyboard.type(" and\n then more than there is room for")
    await expect(altTextOf(page, 1)).toHaveValue(`${"a".repeat(290)} and then `)
    await altTextOf(page, 1).fill("Two sarees on the stall's table")
    await page.keyboard.press("Escape")
    await expect(popoverOf(page, 1)).toBeHidden()
    await expect(photographAt(page, 1)).toBeFocused()
    await expect(photographAt(page, 1)).toHaveAccessibleName(
      "Photograph 1, Two sarees on the stall's table"
    )
    await saveButton(page).click()
    await expect(says(page, "The About page is saved")).toBeVisible()

    await expectOnTheStore(page, [{ ...first!, alt: "Two sarees on the stall's table" }, ...rest])
    expect(await altTextOnPiece(api, first!.url)).toBe(own)
  } finally {
    await saveAbout(api)
  }
})

test("the keyboard moves a photograph a place earlier or later, and the focus goes with it", async ({
  page,
  request,
}) => {
  const [first, second, third, ...rest] = await openEditor(page, request)
  const move = async (from: number, way: "Earlier" | "Later") => {
    await expect(photographAt(page, from)).toBeFocused()
    await page.keyboard.press("Enter")
    await expect(altTextOf(page, from)).toBeFocused()
    const button = popoverOf(page, from).getByRole("button", { name: way })
    await expect(async () => {
      await page.keyboard.press("Tab")
      await expect(button).toBeFocused({ timeout: 100 })
    }).toPass()
    await page.keyboard.press("Enter")
    await expect(popoverOf(page, from)).toBeHidden()
  }
  try {
    await photographAt(page, 1).focus()
    await move(1, "Later")
    await expect(photographAt(page, 2)).toHaveAccessibleName(`Photograph 2, ${first!.alt}`)
    await move(2, "Later")
    await move(3, "Earlier")
    await move(2, "Later")
    await expect(photographAt(page, 3)).toBeFocused()

    // The first has no place before it, and the last none after.
    for (const [n, way] of [
      [1, "Earlier"],
      [6, "Later"],
    ] as const) {
      await photographAt(page, n).click()
      await expect(popoverOf(page, n).getByRole("button", { name: way })).toBeDisabled()
      await page.keyboard.press("Escape")
    }

    await saveButton(page).click()
    await expect(says(page, "The About page is saved")).toBeVisible()
    await expectOnTheStore(page, [second!, third!, first!, ...rest])
  } finally {
    await saveAbout(await adminApi(request))
  }
})

test("a version that is brought back brings its own six over photographs that were changed", async ({
  page,
  request,
}) => {
  const api = await adminApi(request)
  const earlier = (await sixPhotographs(api)).reverse()
  await saveAbout(api, {}, earlier)
  await openEditor(page, request)
  try {
    // One is replaced, one has another alt text, and two changed places.
    await openPicker(page, 2)
    await tilesOf(page).first().click()
    await expect(photographAt(page, 2)).toBeFocused()
    await photographAt(page, 5).click()
    await altTextOf(page, 5).fill("Another alt text")
    await popoverOf(page, 5).getByRole("button", { name: "Later" }).click()
    await expect(photographAt(page, 6)).toHaveAccessibleName("Photograph 6, Another alt text")

    await page.getByRole("button", { name: "Saved versions" }).click()
    await page
      .getByRole("dialog", { name: "Saved versions" })
      .getByRole("listitem")
      .nth(1)
      .getByRole("button", { name: /^Bring back/ })
      .click()
    await page.getByRole("alertdialog").getByRole("button", { name: "Bring back" }).click()

    for (const [at, { url, alt }] of earlier.entries()) {
      await expect(photographAt(page, at + 1)).toHaveAccessibleName(`Photograph ${at + 1}, ${alt}`)
      expect(await addressOn(photographAt(page, at + 1))).toBe(url)
    }
    await photographAt(page, 6).click()
    await expect(altTextOf(page, 6)).toHaveValue(earlier[5]!.alt)
    await page.keyboard.press("Escape")

    await saveButton(page).click()
    await expect(says(page, "The About page is saved")).toBeVisible()
    await expectOnTheStore(page, earlier)
  } finally {
    await saveAbout(api)
  }
})

test("a save is refused while a frame is empty or a photograph has no alt text, and goes to it", async ({
  page,
  request,
}) => {
  const api = await adminApi(request)
  await forgetAbout(api)
  try {
    await signInToAdmin(page)
    await page.goto(EDITOR)
    const sent: string[] = []
    page.on("request", (request) => {
      if (request.method() === "POST" && request.url().endsWith("/admin/pages/about")) {
        sent.push(request.url())
      }
    })
    // An empty frame has no alt text to write.
    await photographAt(page, 5).click()
    await expect(altTextOf(page, 5)).toBeDisabled()
    await page.keyboard.press("Escape")
    await openPicker(page, 5)
    await upload(page, { name: "stall.png", mimeType: "image/png", buffer: PIXEL_PNG })
    await expect(pickerOf(page)).toBeHidden()

    await saveButton(page).click()
    await expect(
      says(page, "Photograph 5's alt text is empty. Photographs 1, 2, 3, 4 and 6 are missing.")
    ).toBeVisible()
    await expect(photographAt(page, 5)).toBeFocused()
    await expect(photographAt(page, 5)).toBeInViewport()
    await page.keyboard.press("Enter")
    await altTextOf(page, 5).fill("The stall")
    await saveButton(page).click()
    await expect(says(page, "Photographs 1, 2, 3, 4 and 6 are missing.")).toBeVisible()
    await expect(photographAt(page, 1)).toBeFocused()
    await expect(photographAt(page, 5)).toHaveAccessibleName("Photograph 5, The stall")
    expect(sent).toEqual([])
  } finally {
    await saveAbout(api)
  }
})

test("a refused upload says why, in the picker, and the photograph before it stays", async ({
  page,
  request,
}) => {
  const [first] = await openEditor(page, request)
  await openPicker(page, 1)
  const picker = pickerOf(page)
  // Every photograph can be chosen, a HEIC too, so that the route can say what is wrong with it.
  await expect(picker.locator('input[type="file"]')).toHaveAttribute("accept", "image/*")

  const png = "image/png"
  const heic = Buffer.from("\0\0\0\x18ftypheic\0\0\0\0mif1heic", "latin1")
  const refusals = [
    [
      { name: "IMG_0042.HEIC", mimeType: "image/heic", buffer: heic },
      "IMG_0042.HEIC is a HEIC photo. Set iPhone Camera Formats to Most Compatible, or share the photo as JPEG",
    ],
    [{ name: "empty.png", mimeType: png, buffer: Buffer.alloc(0) }, "empty.png is empty"],
    [
      { name: "large.png", mimeType: png, buffer: Buffer.alloc(10 * 1024 * 1024 + 1) },
      "large.png is larger than 10 MB",
    ],
    [
      { name: "words.png", mimeType: png, buffer: Buffer.from("Not a photograph") },
      "words.png is not a JPEG, PNG or WebP photo",
    ],
    [
      { name: "saree.jpg", mimeType: "image/jpeg", buffer: PIXEL_PNG },
      "saree.jpg is a PNG but was sent as image/jpeg",
    ],
    [
      { name: "saree", mimeType: png, buffer: PIXEL_PNG },
      "saree is a PNG, so its name must end in .png",
    ],
  ] as const
  for (const [file, sentence] of refusals) {
    await upload(page, file)
    await expect(picker.getByRole("alert")).toHaveText(sentence)
    await expect(picker).toBeVisible()
  }
  await expectAdminAccessible(page)

  // An answer with no sentence of the store's, and no answer, each have one of the picker's.
  const route = "**/admin/uploads"
  const file = { name: "saree.png", mimeType: png, buffer: PIXEL_PNG }
  for (const how of ["no sentence", "no answer"]) {
    await page.route(route, (request) =>
      how === "no answer" ? request.abort() : request.fulfill({ status: 413, body: "" })
    )
    await upload(page, { ...file, name: `${how}.png` })
    await expect(picker.getByRole("alert")).toHaveText(
      "The photograph didn't upload. Check that it is 10 MB or smaller, and try again."
    )
    await upload(page, refusals[1][0])
    await page.unroute(route)
  }

  // A tile pressed while a file is on its way is the later choice, and the file changes nothing.
  let letGo = () => {}
  const held = new Promise<void>((resolve) => (letGo = resolve))
  await page.route(route, async (request) => {
    await held
    await request.continue()
  })
  await upload(page, file)
  await expect(picker.getByRole("alert")).toHaveCount(0)
  await expect(picker.getByRole("button", { name: "Upload" })).toBeDisabled()
  await expect(picker.getByRole("status")).toHaveText("Uploading")
  const url = await addressOn(tilesOf(page).nth(3))
  expect(url).not.toBe(first!.url)
  await tilesOf(page).nth(3).click()
  await expect(picker).toBeHidden()
  const answered = page.waitForResponse(route)
  letGo()
  await (await answered).finished()
  await page.waitForTimeout(200)
  expect(await addressOn(photographAt(page, 1))).toBe(url)
})

test("where the shop resizes its photographs the editor loads their small copies alone, and saves the originals", async ({
  page,
  request,
}) => {
  // The live store's answer, on this machine: the copies stand where the shop loads them from.
  const copies = `${STOREFRONT}/cdn-cgi/image/width=480,quality=75,format=auto/`
  const six = (await saveAbout(await adminApi(request))).photographs
  await page.route("**/admin/pages/about", async (route) => {
    if (route.request().method() !== "GET") return route.continue()
    const answer = await route.fetch()
    return route.fulfill({ json: { ...(await answer.json()), small_copies_at: copies } })
  })
  await page.route(`${STOREFRONT}/cdn-cgi/**`, (route) =>
    route.fulfill({ contentType: "image/png", body: PIXEL_PNG })
  )
  const loaded: string[] = []
  page.on("request", (request) => {
    if (request.resourceType() === "image") loaded.push(request.url())
  })
  try {
    await signInToAdmin(page)
    await page.goto(EDITOR)
    for (const [at, { url }] of six.entries()) {
      expect(await addressOn(photographAt(page, at + 1))).toBe(`${copies}${url}`)
    }
    await openPicker(page, 2)
    for (const tile of (await tilesOf(page).all()).slice(0, 6)) {
      expect(await addressOn(tile)).toMatch(/\/cdn-cgi\/image\/width=480,.+\/http:.+\/static\/.+/)
    }
    const chosen = (await addressOn(tilesOf(page).nth(1))).slice(copies.length)
    await tilesOf(page).nth(1).click()
    await expect(pickerOf(page)).toBeHidden()
    await expect.poll(() => loaded.some((address) => address.endsWith(chosen))).toBe(true)
    expect(loaded.filter((address) => new URL(address).pathname.startsWith("/static/"))).toEqual([])

    const saved = page.waitForRequest(
      (request) => request.method() === "POST" && request.url().endsWith("/admin/pages/about")
    )
    await saveButton(page).click()
    const { photographs } = (await saved).postDataJSON() as { photographs: { url: string }[] }
    expect(photographs.map(({ url }) => url)).toEqual(
      six.map(({ url }, at) => (at === 1 ? chosen : url))
    )
    await expect(says(page, "The About page is saved")).toBeVisible()
  } finally {
    await saveAbout(await adminApi(request))
  }
})

for (const width of [390, 1280]) {
  test(`axe finds nothing in the photograph's popover and the picker at ${width} px, and nothing runs over with the text at 200 percent`, async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width, height: 800 })
    await openEditor(page, request)
    const picker = pickerOf(page)
    const popover = popoverOf(page, 6)
    const open = async () => {
      await photographAt(page, 6).click()
      await expect(altTextOf(page, 6)).toBeFocused()
    }
    const replace = async () => {
      await popover.getByRole("button", { name: "Replace" }).click()
      await expect(tilesOf(page).first()).toBeVisible()
      // Opened again before it has faded out, a popover takes no focus: no hand is that fast.
      await expect(
        page.getByRole("dialog", { name: "Photograph 6", exact: true, includeHidden: true })
      ).toHaveCount(0)
    }
    await open()
    await expectAdminAccessible(page)
    await replace()
    await expectAdminAccessible(page)
    await picker.getByRole("button", { name: "Close", exact: true }).click()
    await expect(photographAt(page, 6)).toBeFocused()

    for (const percent of [100, 200]) {
      if (percent > 100) await enlargeText(page, percent)
      await open()
      await expectNoSidewaysScroll(page)
      await expect(popover).toBeInViewport({ ratio: 1 })
      await expectTextInsideBoxes(page, popover)
      await replace()
      await expect(pagerButton(page, "Next")).toBeInViewport({ ratio: 1 })
      await expectTextInsideBoxes(page, picker)
      // Nothing in the window is wider than it, but a piece's name, which is cut where its tile ends.
      const right = await picker.evaluate((picker) => {
        const edges = [...picker.querySelectorAll("*")].map((box) => box.getBoundingClientRect())
        return Math.max(...edges.map(({ right }) => right)) - picker.getBoundingClientRect().right
      })
      expect(right).toBeLessThanOrEqual(0)
      await page.keyboard.press("Escape")
      await expect(picker).toBeHidden()
    }
  })
}
