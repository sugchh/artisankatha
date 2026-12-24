import {
  expect,
  test,
  type APIRequestContext,
  type Locator,
  type Page,
  type Route,
} from "@playwright/test"

import { adminApi, signInToAdmin } from "../admin-api"
import { waitForStreamedSections } from "../browse/checks"
import { forgetAbout, saveAbout } from "../stack/about"
import { STOREFRONT } from "../stack/addresses"
import { adminsDrawing, differences, storesDrawing } from "./about-drawings"
import { EDITOR, PLACES, savesOf, saveButton, says, typeOver, wordsAt } from "./about-editor"
import { expectAdminAccessible } from "./checks"

// The operator types over About's words in Admin and saves (ADR 0175). A case that saves a version
// leaves the release's words saved, as every case of About's does.

test("the operator changes the greeting and a button, and the store shows both at the next visit", async ({
  page,
  request,
}) => {
  const api = await adminApi(request)
  await saveAbout(api)
  const shopper = await page.context().newPage()
  const main = shopper.getByRole("main")
  /** All that the home and the footer say. */
  const elsewhere = async () => {
    await shopper.goto(STOREFRONT)
    await waitForStreamedSections(shopper)
    await expect(main.getByRole("region", { name: "How the stall works" })).toBeVisible()
    return [await main.innerText(), await shopper.getByRole("contentinfo").innerText()]
  }
  const before = await elsewhere()

  try {
    await signInToAdmin(page)
    await page.goto(EDITOR)
    await expect(wordsAt(page, "Greeting")).toHaveText("Namaskar!")
    await expect(saveButton(page)).toBeDisabled()
    await typeOver(page, "Greeting", "Vanakkam!")
    await typeOver(page, "First button", "Look around")
    await saveButton(page).click()
    await expect(says(page, "The About page is saved")).toBeVisible()
    await expect(saveButton(page)).toBeDisabled()

    await shopper.goto(`${STOREFRONT}/about`)
    await expect(main.getByText("Vanakkam!", { exact: true })).toBeVisible()
    await expect(main.getByRole("link", { name: "Look around" })).toHaveAttribute("href", "/shop")
    // The last button has words of its own, which nobody changed.
    await expect(main.getByRole("link", { name: "See what's new" })).toHaveAttribute(
      "href",
      "/shop"
    )
    expect(await elsewhere()).toEqual(before)
  } finally {
    await saveAbout(api)
  }
})

/** Opens the editor on the release's words. A case that saves nothing leaves nothing to put back. */
async function openEditor(page: Page, request: APIRequestContext) {
  await saveAbout(await adminApi(request))
  await signInToAdmin(page)
  await page.goto(EDITOR)
  await expect(wordsAt(page, "Greeting")).toHaveText("Namaskar!")
}

/** Puts these words in a place at once, as a text put in by a program would come. */
async function fill(page: Page, place: string, words: string) {
  await wordsAt(page, place).click()
  await page.keyboard.press("ControlOrMeta+A")
  await page.keyboard.insertText(words)
  await expect(wordsAt(page, place)).toHaveText(words)
}

/** Moves the caret so many letters left of the end of the place that is typed in. */
async function lettersFromTheEnd(page: Page, letters: number) {
  await page.keyboard.press("ControlOrMeta+A")
  await page.keyboard.press("ArrowRight")
  for (let at = 0; at < letters; at++) await page.keyboard.press("ArrowLeft")
}

test("the keyboard alone reaches every place by its name, changes it and saves, and nothing else is typed in", async ({
  page,
  request,
}) => {
  await openEditor(page, request)
  const places = page.getByRole("main").getByRole("textbox")
  await expect(places).toHaveCount(PLACES.length)
  // The six photographs stand after the first button, as on the page, and take no letter.
  const photographs = page
    .getByRole("tabpanel")
    .getByRole("button", { name: /^Photograph [1-6], / })
  await expect(photographs).toHaveCount(6)

  await page.getByRole("tab", { name: "Phone" }).focus()
  await page.keyboard.press("Tab")
  await expect(page.getByRole("tabpanel")).toBeFocused()
  await page.keyboard.type("Nothing here takes a letter")
  for (const [at, [name]] of PLACES.entries()) {
    await page.keyboard.press("Tab")
    const place = places.nth(at)
    await expect(place).toBeFocused()
    await expect(place).toHaveAccessibleName(name)
    const before = await place.innerText()
    await page.keyboard.type("A ")
    expect(await place.innerText()).toBe(`A ${before}`)
    if (name !== "First button") continue
    for (const photograph of await photographs.all()) {
      const alt = await photograph.getByRole("img").getAttribute("alt")
      await page.keyboard.press("Tab")
      await expect(photograph).toBeFocused()
      await page.keyboard.type("Nothing")
      await expect(photograph.getByRole("img")).toHaveAccessibleName(alt!)
    }
  }
  /** The bar at the top covers no line of the place that has the focus. */
  const inSight = () =>
    page.evaluate(() => {
      const place = document.activeElement!
      const { x, y, width, height } = place.getBoundingClientRect()
      const shown = [y + 1, y + height - 1].map((y) =>
        place.contains(document.elementFromPoint(x + width / 2, y))
      )
      return shown.every(Boolean)
    })
  try {
    for (const at of [...PLACES.keys()].reverse()) {
      await expect(places.nth(at)).toBeFocused()
      expect(await inSight(), PLACES[at]![0]).toBe(true)
      await page.keyboard.press("Shift+Tab")
      if (PLACES[at]![0] !== "First section's heading") continue
      for (const photograph of (await photographs.all()).reverse()) {
        await expect(photograph).toBeFocused()
        expect(await inSight(), "a photograph").toBe(true)
        await page.keyboard.press("Shift+Tab")
      }
    }
    await page.keyboard.press("Shift+Tab")
    await expect(saveButton(page)).toBeFocused()
    await page.keyboard.press("Enter")
    await expect(says(page, "The About page is saved")).toBeVisible()
  } finally {
    await saveAbout(await adminApi(request))
  }
})

test("words that are Admin's own shortcuts go in as they are typed, and take the operator nowhere", async ({
  page,
  request,
}) => {
  await openEditor(page, request)
  /** Types over a field as a hand does: letter by letter, then a rest, when a shortcut would run. */
  const typeByHand = async (field: Locator, words: string) => {
    await field.click()
    await page.keyboard.press("ControlOrMeta+A")
    await page.waitForTimeout(600)
    await page.keyboard.type(words, { delay: 120 })
    await page.waitForTimeout(600)
    await expect(page.getByRole("alertdialog")).toHaveCount(0)
    await expect(page).toHaveURL(/\/app\/settings\/about$/)
    expect((await page.request.get("/admin/users/me")).status()).toBe(200)
  }
  // Admin goes to Orders for the first, to Inventory for the second, and signs out for the third.
  for (const words of ["go", "gi", "bye"]) {
    await typeByHand(wordsAt(page, "Closing line"), words)
    await expect(wordsAt(page, "Closing line")).toHaveText(words)
  }
  await typeByHand(wordsAt(page, PARAGRAPHS), "bye")
  await expect(wordsAt(page, PARAGRAPHS)).toHaveText("bye")

  // Nor do the two fields that a photograph opens.
  await page.getByRole("tabpanel").getByRole("button", { name: "Photograph 1, " }).click()
  const altText = page.getByRole("textbox", { name: "Alt text" })
  await typeByHand(altText, "bye")
  await expect(altText).toHaveValue("bye")
  await page.getByRole("button", { name: "Replace" }).click()
  const search = page.getByRole("textbox", { name: "Search pieces" })
  await typeByHand(search, "bye")
  await expect(search).toHaveValue("bye")
  await page.keyboard.press("Escape")

  // A shortcut with Ctrl or Cmd held still runs from a place: this one opens Admin's search.
  await wordsAt(page, "Closing line").click()
  await page.keyboard.press("ControlOrMeta+k")
  await expect(page.getByRole("dialog")).toBeVisible()
})

test("a place takes no letter past its limit, and the caret stays where it is", async ({
  page,
  request,
}) => {
  await openEditor(page, request)
  for (const [name, limit] of PLACES) {
    await test.step(name, async () => {
      const full = "abcdefghij".repeat(limit / 10 + 1).slice(0, limit)
      await fill(page, name, full)
      await page.keyboard.type("XY")
      await expect(wordsAt(page, name)).toHaveText(full)

      // In the middle too. The letter that goes is the one before the caret, and there is room again.
      await lettersFromTheEnd(page, 5)
      await page.keyboard.type("X")
      await page.keyboard.press("Backspace")
      await page.keyboard.type("YZ")
      await expect(wordsAt(page, name)).toHaveText(
        `${full.slice(0, limit - 6)}Y${full.slice(limit - 5)}`
      )
      // A letter over words that are chosen takes their room.
      await page.keyboard.press("Shift+ArrowLeft")
      await page.keyboard.press("Shift+ArrowLeft")
      await page.keyboard.type("123")
      await expect(wordsAt(page, name)).toHaveText(
        `${full.slice(0, limit - 7)}12${full.slice(limit - 5)}`
      )
    })
  }
})

const PARAGRAPHS = "First section's text"

/** Pastes a text over what is chosen, as a page or a letter gives it: its words, and its look. */
async function paste(page: Page, words: string) {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"])
  await page.evaluate(async (words) => {
    const look = `<h1 style="color: red">${words.replaceAll("\n", "<br>")}</h1><img src="x.png">`
    const as = (type: string, text: string) => ({ [type]: new Blob([text], { type }) })
    await navigator.clipboard.write([
      new ClipboardItem({ ...as("text/plain", words), ...as("text/html", look) }),
    ])
  }, words)
  await page.keyboard.press("ControlOrMeta+V")
}

test("a paste brings its plain words alone, as many as there is room for", async ({
  page,
  request,
}) => {
  await openEditor(page, request)
  const title = wordsAt(page, "Title")
  await title.click()
  await page.keyboard.press("ControlOrMeta+A")
  await paste(page, "Our\n\n  stall\n")
  await expect(title).toHaveText("Our stall", { useInnerText: true })
  await expect(title.locator("*")).toHaveCount(0)
  await page.keyboard.type("!")
  await expect(title).toHaveText("Our stall!")

  // In the middle of a paragraph it brings paragraphs, and one undo takes it all back.
  const paragraphs = wordsAt(page, PARAGRAPHS).getByRole("paragraph")
  await fill(page, PARAGRAPHS, "We sell crafts.")
  await lettersFromTheEnd(page, 7)
  await paste(page, "pots.\r\n\r\nAnd we sell ")
  await expect(paragraphs).toHaveText(["We sell pots.", "And we sell crafts."])
  await page.keyboard.press("ControlOrMeta+Z")
  await expect(paragraphs).toHaveText(["We sell crafts."])
  await paste(page, "pots.\r\n\r\nAnd we sell ")
  await page.keyboard.type("old ")
  await expect(paragraphs).toHaveText(["We sell pots.", "And we sell old crafts."])
  await expect(paragraphs.locator("*")).toHaveCount(0)

  // Past the limit the rest stays out, and the caret stands after what went in.
  await fill(page, "Greeting", "Hello, all of you")
  await lettersFromTheEnd(page, 10)
  await paste(page, "there and everywhere")
  await expect(wordsAt(page, "Greeting")).toHaveText("Hello, there aall of you")
  await page.keyboard.press("Backspace")
  await expect(wordsAt(page, "Greeting")).toHaveText("Hello, there all of you")
  await fill(page, PARAGRAPHS, "a".repeat(790))
  await paste(page, "\n1234\n5678\n")
  await expect(paragraphs).toHaveText([`${"a".repeat(790)}1234`, "5678"])
})

/** Drags a word of a place to the start of another place, or of its own, as a hand does. */
async function dragWord(page: Page, word: string, from: string, to: string) {
  /** Where words stand on the screen, once they are chosen. */
  const choose = (place: string, words: string) =>
    wordsAt(page, place).evaluate((box, words) => {
      const text = box.firstChild as Text
      const start = text.data.indexOf(words)
      getSelection()!.setBaseAndExtent(text, start, text, start + words.length)
      const { x, y, width, height } = getSelection()!.getRangeAt(0).getBoundingClientRect()
      return { left: x, centre: x + width / 2, middle: y + height / 2 }
    }, words)
  const end = await choose(to, (await wordsAt(page, to).innerText())[0]!)
  const start = await choose(from, word)
  await page.mouse.move(start.centre, start.middle)
  await page.mouse.down()
  // On a Mac Chrome picks words up only once they have been held for a moment.
  await page.waitForTimeout(400)
  await page.mouse.move(start.centre + 10, start.middle, { steps: 5 })
  await page.mouse.move(end.left + 1, end.middle, { steps: 10 })
  await page.mouse.up()
}

test("a word dragged to another place goes there whole, or stays where it was", async ({
  page,
  request,
}) => {
  await openEditor(page, request)
  await page.setViewportSize({ width: 1280, height: 800 })
  const text = wordsAt(page, "First statement's text")
  const title = wordsAt(page, "First statement's title")
  const drag = () => dragWord(page, "every", "First statement's text", "First statement's title")
  await fill(page, "First statement's text", "We buy every piece.")
  // The title takes 40 letters. The first has no room, and the second has some for a part of the word.
  for (const letters of [40, 37]) {
    await fill(page, "First statement's title", "a".repeat(letters))
    await drag()
    await expect(text).toHaveText("We buy every piece.")
    await expect(title).toHaveText("a".repeat(letters))
  }
  await fill(page, "First statement's title", "a".repeat(35))
  await drag()
  await expect(title).toHaveText(`every${"a".repeat(35)}`)
  await expect(text).toHaveText("We buy piece.")

  // A word that moves inside a full place needs no more room.
  await fill(page, "First statement's title", `${"a".repeat(35)}every`)
  await dragWord(page, "every", "First statement's title", "First statement's title")
  await expect(title).toHaveText(`every${"a".repeat(35)}`)
})

test("Enter starts a paragraph in the one text that has them, and nowhere else", async ({
  page,
  request,
}) => {
  await openEditor(page, request)
  for (const [name] of PLACES.filter(([name]) => name !== PARAGRAPHS)) {
    const before = await wordsAt(page, name).innerText()
    await wordsAt(page, name).click()
    await page.keyboard.press("Enter")
    await page.keyboard.press("Shift+Enter")
    expect(await wordsAt(page, name).innerText()).toBe(before)
  }
  await expect(saveButton(page)).toBeDisabled()

  const paragraphs = wordsAt(page, PARAGRAPHS).getByRole("paragraph")
  await fill(page, PARAGRAPHS, "One and two")
  await lettersFromTheEnd(page, 3)
  await page.keyboard.press("Enter")
  await expect(paragraphs).toHaveText(["One and ", "two"])
  await lettersFromTheEnd(page, 0)
  await page.keyboard.press("Shift+Enter")
  await page.keyboard.type("three")
  await expect(paragraphs).toHaveText(["One and ", "two", "three"])
  await lettersFromTheEnd(page, 5)
  await page.keyboard.press("Backspace")
  await expect(paragraphs).toHaveText(["One and ", "twothree"])

  // Three presses choose one paragraph, and what goes over it leaves the next one alone.
  await page.keyboard.press("ControlOrMeta+A")
  await paste(page, "One\nTwo\nThree")
  await expect(paragraphs).toHaveText(["One", "Two", "Three"])
  await paragraphs.nth(1).click({ clickCount: 3 })
  await page.keyboard.type("Second")
  await expect(paragraphs).toHaveText(["One", "Second", "Three"])
  await paragraphs.first().click({ clickCount: 3 })
  await paste(page, "First")
  await expect(paragraphs).toHaveText(["First", "Second", "Three"])

  // Two paragraphs are saved with two line breaks between them, which count as the schema counts.
  await fill(page, PARAGRAPHS, "a".repeat(799))
  await page.keyboard.press("Enter")
  await expect(paragraphs).toHaveCount(1)
})

test("an emoji and a letter of an input method count as the save counts them, and none is cut in two", async ({
  page,
  request,
}) => {
  await openEditor(page, request)
  const greeting = wordsAt(page, "Greeting")
  await fill(page, "Greeting", "a".repeat(22))
  await page.keyboard.insertText("🙏")
  await expect(greeting).toHaveText(`${"a".repeat(22)}🙏`)
  await fill(page, "Greeting", "a".repeat(23))
  await page.keyboard.insertText("🙏")
  await expect(greeting).toHaveText("a".repeat(23))
  await page.keyboard.press("ControlOrMeta+A")
  await paste(page, `a${"🙏".repeat(12)}`)
  await expect(greeting).toHaveText(`a${"🙏".repeat(11)}`)

  // An input method writes its letters where they stand and changes them until it is done, and no
  // page can stop it on the way. What it wrote past the limit goes once it is done.
  const browser = await page.context().newCDPSession(page)
  const composing = (text: string) =>
    browser.send("Input.imeSetComposition", {
      text,
      selectionStart: text.length,
      selectionEnd: text.length,
    })
  for (const [name, letters] of [
    ["Greeting", 21],
    [PARAGRAPHS, 797],
  ] as const) {
    const before = "b".repeat(letters - 1)
    await fill(page, name, `${before}b`)
    await lettersFromTheEnd(page, 1)
    await composing("n")
    await composing("na")
    await composing("nam")
    await composing("namas")
    await browser.send("Input.insertText", { text: "namask" })
    await expect(wordsAt(page, name)).toHaveText(`${before}namb`)
    await page.keyboard.press("Backspace")
    await page.keyboard.type("e")
    await expect(wordsAt(page, name)).toHaveText(`${before}naeb`)
  }
})

test("a place emptied shows its name, and takes words again", async ({ page, request }) => {
  await openEditor(page, request)
  /** What the page shows in a place with no words. */
  const shownIn = (place: string) =>
    wordsAt(page, place).evaluate((box) => getComputedStyle(box, "::before").content)
  for (const [name] of PLACES) {
    expect(await shownIn(name)).toBe("none")
    await wordsAt(page, name).click()
    await page.keyboard.press("ControlOrMeta+A")
    await page.keyboard.press("Backspace")
    await page.keyboard.press("Backspace")
    await page.keyboard.press("Delete")
    await expect(wordsAt(page, name)).toHaveText("")
    expect(await shownIn(name)).toBe(`"${name}"`)
    await expect(wordsAt(page, name)).toBeVisible()
    await page.keyboard.type("Words")
    expect(await shownIn(name)).toBe("none")
    await expect(wordsAt(page, name)).toHaveText("Words")
  }
  await wordsAt(page, PARAGRAPHS).click()
  await page.keyboard.press("Enter")
  await page.keyboard.type("More")
  await expect(wordsAt(page, PARAGRAPHS).getByRole("paragraph")).toHaveText(["Words", "More"])
})

test("undo takes back what was typed, and with nothing changed Save is off", async ({
  page,
  request,
}) => {
  await openEditor(page, request)
  const save = saveButton(page)
  await wordsAt(page, "Closing line").click()
  await lettersFromTheEnd(page, 0)
  await page.keyboard.type(" Here")
  await expect(save).toBeEnabled()
  await page.keyboard.press("ControlOrMeta+Z")
  await expect(wordsAt(page, "Closing line")).toHaveText("Every piece in the stall, newest first.")
  await expect(save).toBeDisabled()
  await page.keyboard.press("ControlOrMeta+Shift+Z")
  await expect(wordsAt(page, "Closing line")).toHaveText(
    "Every piece in the stall, newest first. Here"
  )
  await expect(save).toBeEnabled()

  // It does so after the operator went elsewhere and came back.
  await page.keyboard.type(" ")
  await wordsAt(page, "Greeting").click()
  await wordsAt(page, "Closing line").click()
  await page.keyboard.press("ControlOrMeta+Z")
  await page.keyboard.press("ControlOrMeta+Z")
  await expect(wordsAt(page, "Closing line")).toHaveText("Every piece in the stall, newest first.")
  await expect(save).toBeDisabled()

  // A space at an end is no change, and a paragraph with no words is none.
  await lettersFromTheEnd(page, 0)
  await page.keyboard.type(" ")
  await wordsAt(page, PARAGRAPHS).click()
  await lettersFromTheEnd(page, 0)
  await page.keyboard.press("Enter")
  await expect(wordsAt(page, PARAGRAPHS).getByRole("paragraph")).toHaveCount(3)
  await expect(save).toBeDisabled()

  // The look is the page's: no key makes a letter bold.
  await page.keyboard.press("ControlOrMeta+B")
  await page.keyboard.type("Bold")
  await expect(wordsAt(page, PARAGRAPHS).getByRole("paragraph").last()).toHaveText("Bold")
  await expect(wordsAt(page, PARAGRAPHS).getByRole("paragraph").locator("*")).toHaveCount(0)
})

test("what is typed stays from Laptop to Phone, and stands where the store draws it", async ({
  page,
  request,
}) => {
  const api = await adminApi(request)
  await openEditor(page, request)
  const shopper = await page.context().newPage()
  const main = shopper.getByRole("main")
  await page.setViewportSize({ width: 1800, height: 900 })
  try {
    for (const { screen, other, title } of [
      { screen: "Laptop", other: "Phone", title: "A stall for the crafts of India" },
      { screen: "Phone", other: "Laptop", title: "The crafts of India in one stall" },
    ] as const) {
      await page.getByRole("tab", { name: screen }).click()
      await typeOver(page, "Greeting", "Nomoshkar!")
      await typeOver(page, "Title", title)
      await typeOver(page, "Lead", "<b>Every piece</b> is by hand &amp; from one of our crafts.")
      await typeOver(page, "Last button", "Look around the stall ")
      await wordsAt(page, "First statement's text").click()
      await lettersFromTheEnd(page, 20)
      await page.keyboard.type("more and more ")

      // Paragraphs, with a space and a paragraph too many, as a hand types them.
      await wordsAt(page, PARAGRAPHS).click()
      await page.keyboard.press("ControlOrMeta+A")
      await page.keyboard.type("We are a small team in Kolkata.  We buy from the people who make ")
      await page.keyboard.type("the pieces, and we pack each parcel ourselves in a card box.")
      await page.keyboard.press("Enter")
      await page.keyboard.press("Enter")
      await page.keyboard.type("Write to us about any piece, before you buy it or after.")
      await page.keyboard.press("Enter")
      await page.keyboard.type("We answer in English, Bengali and Hindi. ")
      const saved = page.waitForResponse(
        (answer) => answer.url().endsWith("/admin/pages/about") && answer.ok()
      )
      await saveButton(page).click()
      await saved

      // The same drawing that was typed in, which nothing drew again since.
      const store = await storesDrawing(shopper, screen)
      await expect(main.getByRole("heading", { level: 1 })).toHaveText(title)
      expect(differences(store, await adminsDrawing(page, screen))).toEqual([])
      // The words are text on both sides, and never a page's code.
      await expect(
        main.getByText("<b>Every piece</b> is by hand &amp; from one of our crafts.")
      ).toBeVisible()
      await expect(
        main.getByRole("region", { name: "Who runs the stall" }).getByRole("paragraph")
      ).toHaveText([
        "We are a small team in Kolkata. We buy from the people who make the pieces, and we pack each parcel ourselves in a card box.",
        "Write to us about any piece, before you buy it or after.",
        "We answer in English, Bengali and Hindi.",
      ])

      // Not saved yet, and there on the other screen.
      await typeOver(page, "Closing line", `Typed on the ${screen}`)
      await page.getByRole("tab", { name: other }).click()
      await expect(wordsAt(page, "Closing line")).toHaveText(`Typed on the ${screen}`)
      await expect(saveButton(page)).toBeEnabled()
    }
  } finally {
    await saveAbout(api)
  }
})

const ROUTE = "**/admin/pages/about"

test("before the first save Save says that the photographs are missing, and keeps what was typed", async ({
  page,
  request,
}) => {
  const api = await adminApi(request)
  await forgetAbout(api)
  try {
    await signInToAdmin(page)
    await page.goto(EDITOR)
    const sent = savesOf(page)
    await typeOver(page, "Greeting", "Vanakkam!")
    await saveButton(page).click()
    await expect(says(page, "Photographs 1, 2, 3, 4, 5 and 6 are missing.")).toBeVisible()
    await expect(wordsAt(page, "Greeting")).toHaveText("Vanakkam!")
    await expect(saveButton(page)).toBeEnabled()
    expect(sent).toEqual([])
    await expectAdminAccessible(page)
  } finally {
    await saveAbout(api)
  }
})

test("a save is refused while a place is empty, says which, and goes to the first", async ({
  page,
  request,
}) => {
  await openEditor(page, request)
  const sent = savesOf(page)
  try {
    await typeOver(page, "Greeting", "Vanakkam!")
    for (const place of ["Closing line", "Third statement's title"]) {
      await wordsAt(page, place).click()
      await page.keyboard.press("ControlOrMeta+A")
      await page.keyboard.press("Backspace")
    }
    await page.keyboard.type("  ")
    await saveButton(page).click()
    await expect(
      says(page, "Third statement's title is empty. Closing line is empty.")
    ).toBeVisible()
    await expect(wordsAt(page, "Third statement's title")).toBeFocused()
    await expect(wordsAt(page, "Third statement's title")).toBeInViewport()
    await expect(wordsAt(page, "Greeting")).toHaveText("Vanakkam!")
    expect(sent).toEqual([])
    await expectAdminAccessible(page)

    await page.keyboard.type("Wrapped")
    await typeOver(page, "Closing line", "Newest first.")
    await saveButton(page).click()
    await expect(says(page, "The About page is saved")).toBeVisible()
    expect(sent).toHaveLength(1)
  } finally {
    await saveAbout(await adminApi(request))
  }
})

test("a place that holds only characters nobody sees is an empty one", async ({
  page,
  request,
}) => {
  await openEditor(page, request)
  const sent = savesOf(page)
  for (const place of ["Title", PARAGRAPHS]) {
    await wordsAt(page, place).click()
    await page.keyboard.press("ControlOrMeta+A")
    await paste(page, "\u200b")
    // It shows its name, as any empty place does.
    await expect(wordsAt(page, place)).toHaveAttribute("data-empty")
  }
  await saveButton(page).click()
  await expect(says(page, "Title is empty. First section's text is empty.")).toBeVisible()
  await expect(wordsAt(page, "Title")).toBeFocused()
  expect(sent).toEqual([])
  await page.keyboard.type("Our stall")
  await expect(wordsAt(page, "Title")).toHaveText("Our stall")
})

test("a save that fails says so and keeps what was typed, and the next one goes through", async ({
  page,
  request,
}) => {
  await openEditor(page, request)
  try {
    const sent = savesOf(page)
    await typeOver(page, "Greeting", "Vanakkam!")
    const refusal = "Photograph 1 isn't one of the store's own."
    await page.route(ROUTE, (route) => route.fulfill({ status: 400, json: { message: refusal } }))
    await saveButton(page).click()
    await expect(says(page, refusal)).toBeVisible()
    await expect(wordsAt(page, "Greeting")).toHaveText("Vanakkam!")
    await expect(saveButton(page)).toBeEnabled()
    await page.unroute(ROUTE)

    await page.context().setOffline(true)
    await saveButton(page).click()
    await expect(
      says(page, "You're offline, so nothing was sent. Try again once you're back online.")
    ).toBeVisible()
    await page.context().setOffline(false)
    expect(sent).toHaveLength(1)
    await expect(wordsAt(page, "Greeting")).toHaveText("Vanakkam!")

    // What is typed while a save is on its way isn't in it, and stays to be saved.
    await page.route(ROUTE, async (route) => {
      if (route.request().method() === "POST") {
        await wordsAt(page, "Last button").click()
        await page.keyboard.type("Come: ")
      }
      await route.continue()
    })
    await saveButton(page).click()
    await expect(says(page, "The About page is saved")).toBeVisible()
    await page.unroute(ROUTE)
    await expect(wordsAt(page, "Last button")).toHaveText(/Come: /)
    await expect(wordsAt(page, "Last button")).toBeFocused()
    await expect(saveButton(page)).toBeEnabled()
    await page.reload()
    await expect(wordsAt(page, "Greeting")).toHaveText("Vanakkam!")
    await expect(wordsAt(page, "Last button")).toHaveText("See what's new")
  } finally {
    await saveAbout(await adminApi(request))
  }
})

test("a save after the sign-in has ended says so, and goes through once the operator signs in in another tab", async ({
  page,
  request,
}) => {
  await openEditor(page, request)
  try {
    await typeOver(page, "Greeting", "Vanakkam!")
    await page.context().clearCookies()
    await saveButton(page).click()
    await expect(
      says(
        page,
        "Your sign-in to Admin has ended. Sign in again in another tab, then try again here."
      )
    ).toBeVisible()

    const other = await page.context().newPage()
    await signInToAdmin(other)
    await other.close()
    await expect(wordsAt(page, "Greeting")).toHaveText("Vanakkam!")
    await saveButton(page).click()
    await expect(says(page, "The About page is saved")).toBeVisible()
    await expect(saveButton(page)).toBeDisabled()
  } finally {
    await saveAbout(await adminApi(request))
  }
})

test("a save that nobody answers says so in words, and keeps what was typed", async ({
  page,
  request,
}) => {
  await openEditor(page, request)
  await typeOver(page, "Greeting", "Vanakkam!")
  const failures = {
    // As Caddy answers while the backend restarts: no JSON, and over HTTP/2 no status text either.
    "an answer with no words": (route: Route) => route.fulfill({ status: 502, body: "" }),
    // The browser says the same once the sign-in that Cloudflare asks for on the live store has ended.
    "a lost connection": (route: Route) => route.abort(),
  }
  for (const [what, fail] of Object.entries(failures)) {
    await test.step(what, async () => {
      await page.route(ROUTE, fail)
      await saveButton(page).click()
      const answer = says(
        page,
        "The About page didn't save. Try again in a minute. If it still doesn't, sign in to Admin again in another tab."
      )
      await expect(answer).toBeVisible()
      await expect(wordsAt(page, "Greeting")).toHaveText("Vanakkam!")
      await expect(saveButton(page)).toBeEnabled()
      await expect(answer).toHaveCount(0)
      await page.unroute(ROUTE)
    })
  }
})

test("a change that is put back while a save is on its way stays, and is there to be saved", async ({
  page,
  request,
}) => {
  await openEditor(page, request)
  const photographs = page.getByRole("tabpanel").getByRole("button", { name: /^Photograph [12], / })
  /** Moves the first photograph a place later, or back again. */
  const swap = async () => {
    await photographs.first().click()
    await page.getByRole("button", { name: "Later" }).click()
    await expect(page.getByRole("button", { name: "Later" })).toBeHidden()
  }
  const altTexts = () =>
    photographs.getByRole("img").evaluateAll((all) => all.map((one) => one.getAttribute("alt")))
  const before = await altTexts()
  try {
    let letGo = () => {}
    const held = new Promise<void>((resolve) => (letGo = resolve))
    await page.route(ROUTE, async (route) => {
      if (route.request().method() === "POST") await held
      await route.continue()
    })
    await typeOver(page, "Greeting", "Vanakkam!")
    await swap()
    expect(await altTexts()).toEqual([...before].reverse())
    await saveButton(page).click()
    await typeOver(page, "Greeting", "Namaskar!")
    await swap()
    letGo()

    await expect(says(page, "The About page is saved")).toBeVisible()
    await expect(saveButton(page)).toBeEnabled()
    await expect(wordsAt(page, "Greeting")).toHaveText("Namaskar!")
    expect(await altTexts()).toEqual(before)
    // The store has what was sent, until the next save.
    await page.reload()
    await expect(wordsAt(page, "Greeting")).toHaveText("Vanakkam!")
  } finally {
    await saveAbout(await adminApi(request))
  }
})

/** The save goes through, and the backend's answer says that nobody told the storefront. */
const untold = async (route: Route) => {
  if (route.request().method() !== "POST") return route.continue()
  const answer = await route.fetch()
  return route.fulfill({ json: { ...(await answer.json()), storefront_told: false } })
}

test("a save that the store wasn't told of says so, and Save sends it again until it was", async ({
  page,
  request,
}) => {
  await openEditor(page, request)
  await page.setViewportSize({ width: 1280, height: 800 })
  const sentence =
    "The About page is saved, but the store doesn't show it yet. Press Save again in a minute."
  try {
    const sent = savesOf(page)
    await page.route(ROUTE, untold)
    await typeOver(page, "Greeting", "Vanakkam!")
    await saveButton(page).click()
    await expect(page.getByRole("alert")).toHaveText(sentence)
    await expect(saveButton(page)).toBeEnabled()
    await expect(says(page, "The About page is saved")).toHaveCount(0)
    await expectAdminAccessible(page)

    // Nothing here is unsaved, so leaving asks nothing.
    await page.getByRole("link", { name: "Listing values", exact: true }).click()
    await expect(page.getByRole("heading", { name: "Listing values", level: 1 })).toBeVisible()
    await page.goBack()
    await expect(wordsAt(page, "Greeting")).toHaveText("Vanakkam!")

    // The store still shows the version before, so the editor still says so.
    await expect(page.getByRole("alert")).toHaveText(sentence)

    await typeOver(page, "Greeting", "Nomoshkar!")
    const answered = page.waitForResponse(
      (response) => response.request().method() === "POST" && response.url().endsWith("/about")
    )
    await saveButton(page).click()
    await answered
    await expect(page.getByRole("alert")).toHaveText(sentence)
    await page.unroute(ROUTE)
    await saveButton(page).click()
    await expect(says(page, "The About page is saved")).toBeVisible()
    await expect(page.getByRole("alert")).toHaveCount(0)
    await expect(saveButton(page)).toBeDisabled()
    await expect(wordsAt(page, "Greeting")).toHaveText("Nomoshkar!")
    expect(sent).toHaveLength(3)

    await page.reload()
    await expect(wordsAt(page, "Greeting")).toHaveText("Nomoshkar!")
    await expect(page.getByRole("alert")).toHaveCount(0)
    await expect(saveButton(page)).toBeDisabled()
  } finally {
    await saveAbout(await adminApi(request))
  }
})

test("a save that the store wasn't told of can be sent again after a reload and in a new tab, for the hour that the store can take", async ({
  page,
  context,
  request,
}) => {
  await openEditor(page, request)
  /** Whether an editor that was just opened says that the store doesn't show the live version. */
  const expectToSaySo = async (editor: Page, says: boolean) => {
    await expect(wordsAt(editor, "Greeting")).toHaveText("Vanakkam!")
    await expect(editor.getByRole("alert")).toHaveCount(says ? 1 : 0)
    await expect(saveButton(editor)).toBeEnabled({ enabled: says })
  }
  try {
    await page.route(ROUTE, untold)
    await typeOver(page, "Greeting", "Vanakkam!")
    await saveButton(page).click()
    await expectToSaySo(page, true)
    await page.reload()
    await expectToSaySo(page, true)

    const other = await context.newPage()
    await page.close()
    await other.goto(EDITOR)
    await expectToSaySo(other, true)
    // The store asks for the live version by itself once the hour is up.
    const now = Date.now()
    for (const [minutes, says] of [
      [55, true],
      [61, false],
    ] as const) {
      await other.clock.setFixedTime(now + minutes * 60_000)
      await other.reload()
      await expectToSaySo(other, says)
    }
  } finally {
    await saveAbout(await adminApi(request))
  }
})

test("leaving with unsaved changes asks first, by a link, by Back and by a reload", async ({
  page,
  request,
}) => {
  await saveAbout(await adminApi(request))
  await page.setViewportSize({ width: 1280, height: 800 })
  await signInToAdmin(page)
  await page.goto("/app/settings/listing-values")
  const link = (name: string) => page.getByRole("link", { name, exact: true })
  const question = page.getByRole("alertdialog", {
    name: "Are you sure you want to leave this form?",
  })
  const heading = (name: string) => page.getByRole("heading", { name, level: 1 })
  /** The browser's own question before a reload, which this answers with "stay". */
  const asked: string[] = []
  page.on("dialog", (dialog) => {
    asked.push(dialog.type())
    void dialog.dismiss()
  })

  // Nothing changed, so nothing is asked.
  await link("About page").click()
  await expect(wordsAt(page, "Greeting")).toHaveText("Namaskar!")
  await wordsAt(page, "Greeting").click()
  await page.reload()
  await expect(wordsAt(page, "Greeting")).toHaveText("Namaskar!")
  await page.goBack()
  await expect(heading("Listing values")).toBeVisible()
  await link("About page").click()

  await typeOver(page, "Greeting", "Vanakkam!")
  await link("Listing values").click()
  await expect(question).toContainText(
    "You have unsaved changes that will be lost if you exit this form."
  )
  await expectAdminAccessible(page)
  await question.getByRole("button", { name: "Cancel" }).click()
  await expect(question).toBeHidden()
  await expect(link("Listing values")).toBeFocused()
  // The operator goes on where they were, in the middle of a word too.
  await wordsAt(page, "Greeting").click()
  await lettersFromTheEnd(page, 1)
  await page.goBack()
  await expect(question).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(question).toBeHidden()
  await expect(wordsAt(page, "Greeting")).toBeFocused()
  await page.keyboard.type("mm")
  await expect(wordsAt(page, "Greeting")).toHaveText("Vanakkammm!")
  await page.keyboard.press("Backspace")
  await page.keyboard.press("Backspace")
  await page.evaluate(() => location.reload())
  await expect.poll(() => asked).toEqual(["beforeunload"])
  await expect(heading("About page")).toBeVisible()
  await expect(wordsAt(page, "Greeting")).toHaveText("Vanakkam!")

  try {
    await saveButton(page).click()
    await expect(says(page, "The About page is saved")).toBeVisible()
    await link("Listing values").click()
    await expect(heading("Listing values")).toBeVisible()
    await link("About page").click()
    await typeOver(page, "Greeting", "Nomoshkar!")
    await link("Listing values").click()
    await question.getByRole("button", { name: "Continue" }).click()
    await expect(heading("Listing values")).toBeVisible()
    await link("About page").click()
    await expect(wordsAt(page, "Greeting")).toHaveText("Vanakkam!")
    expect(asked).toHaveLength(1)
  } finally {
    await saveAbout(await adminApi(request))
  }
})
