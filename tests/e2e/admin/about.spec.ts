import { readFileSync } from "node:fs"
import path from "node:path"

import { expect, test } from "@playwright/test"

import { adminApi } from "../admin-api"
import { expectAccessible, expectNoOverflow } from "../browse/checks"
import { RELEASE_WORDS, saveAbout, sixPhotographs } from "../stack/about"
import { STOREFRONT } from "../stack/addresses"

// About follows the operator's saves (ADR 0175): a page the build writes as HTML, and that a save
// draws again. These run in the `admin` project, one after another, since a save changes About for
// the whole stack. The old store has no such page.

/** What `next build` wrote for the image, which no later visit changes as it changes .next itself. */
const BUILT = path.join(
  __dirname,
  "../../../apps/storefront/.next/standalone/apps/storefront/.next/server/app"
)

test("a build with no backend writes About as HTML with the release's words, kept under its own tag", () => {
  const html = readFileSync(path.join(BUILT, "about.html"), "utf8")
  expect(html).toContain(`>${RELEASE_WORDS.greeting}</p>`)
  expect(html).toContain(`>${RELEASE_WORDS.title}</h1>`)
  expect(html).toContain(`>${RELEASE_WORDS.close_line}</p>`)
  // A sale, a new piece or a change of the store's settings drops the other two tags, and not this.
  const { headers } = JSON.parse(readFileSync(path.join(BUILT, "about.meta"), "utf8")) as {
    headers: Record<string, string>
  }
  const tags = headers["x-next-cache-tags"]!.split(",").filter((tag) => !tag.startsWith("_N_T_"))
  expect(tags).toEqual(["about"])
})

test("a save shows on About at the next visit, its words, its photographs and its search result, and nowhere else", async ({
  page,
  request,
}) => {
  const api = await adminApi(request)
  const words = {
    greeting: "Vanakkam!",
    title: "Our stall",
    lead: "Crafts from across India, chosen by hand and sent to your door.",
    first_button: "Look around",
    owner_heading: "The people here",
    owner_text: "We are a small team in Kolkata.\n\nWe pack each parcel ourselves.",
    works_heading: "How we work",
    second_statement_title: "Shown as it is",
    second_statement_text: "Each photograph shows the piece you'll receive.",
    close_heading: "See the stall",
    close_line: "The newest pieces come first.",
    last_button: "Show me",
  }
  const photographs = (await sixPhotographs(api)).reverse()
  const main = page.getByRole("main")
  // About stands in the storefront's cache before the save.
  await page.goto(`${STOREFRONT}/about`)
  await expect(main.getByRole("heading", { level: 1 })).toBeVisible()

  try {
    await saveAbout(api, words, photographs)

    await page.goto(`${STOREFRONT}/about`)
    await expect(main.getByRole("heading", { level: 1 })).toHaveText(words.title)
    await expect(main.getByText(words.greeting, { exact: true })).toBeVisible()
    await expect(main.getByText(words.lead)).toBeVisible()
    await expect(main.getByRole("link", { name: words.first_button })).toHaveAttribute(
      "href",
      "/shop"
    )
    await expect(
      main.getByRole("region", { name: words.owner_heading }).getByRole("paragraph")
    ).toHaveText(words.owner_text.split("\n\n"))
    const works = main.getByRole("region", { name: words.works_heading })
    await expect(works.getByRole("listitem")).toHaveText([
      `${RELEASE_WORDS.first_statement_title}${RELEASE_WORDS.first_statement_text}`,
      `${words.second_statement_title}${words.second_statement_text}`,
      `${RELEASE_WORDS.third_statement_title}${RELEASE_WORDS.third_statement_text}`,
    ])
    const close = main.getByRole("region", { name: words.close_heading })
    await expect(close.getByText(words.close_line)).toBeVisible()
    await expect(close.getByRole("link", { name: words.last_button })).toHaveAttribute(
      "href",
      "/shop"
    )

    // All six, in the order they were saved in, each drawn from its file.
    const shown = main.getByRole("img")
    await expect(shown).toHaveCount(6)
    for (const [at, { alt }] of photographs.entries()) {
      await expect(shown.nth(at)).toHaveAccessibleName(alt)
      await shown.nth(at).scrollIntoViewIfNeeded()
      await expect
        .poll(() => shown.nth(at).evaluate((photo: HTMLImageElement) => photo.naturalWidth))
        .toBeGreaterThan(0)
    }

    await expect(page).toHaveTitle(`${words.title} | ArtisanKatha`)
    await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", words.lead)
    await expectNoOverflow(page)
    await expectAccessible(page)

    // The home keeps its three short statements, and the footer the business record's words.
    await page.goto(STOREFRONT)
    await expect(main.getByRole("region", { name: "How the stall works" })).toContainText(
      "We take every photograph ourselves, and each one shows the piece it's listed with."
    )
    await expect(page.getByRole("contentinfo")).toContainText(
      "ArtisanKatha is a project of Nanritam."
    )
  } finally {
    await saveAbout(api)
  }
  await page.goto(`${STOREFRONT}/about`)
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(RELEASE_WORDS.title)
})
