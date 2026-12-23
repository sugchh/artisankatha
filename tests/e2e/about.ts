import type { AdminApi } from "./admin-api"

// About's saved versions as the browser tests make them (ADR 0175): through the Admin route that
// the About editor saves by. A save is live at once for every page of the stack, so the journeys
// that change About's words run one after another, in the `admin` project, and each ends on the
// release's words. The browse projects' own case saves those words alone.

/** What About says before anybody changes it, as the release ships it. */
export const RELEASE_WORDS = {
  greeting: "Namaskar!",
  title: "About the stall",
  lead: "We sell pieces from the crafts of India, starting with West Bengal, and send them anywhere in the country.",
  first_button: "See what's new",
  owner_heading: "Who runs the stall",
  owner_text:
    "ArtisanKatha is a project of Nanritam. It helps artisans from different regions of India earn a decent livelihood by selling their crafts.\n\nSPECTRA, under Nanritam, sells you the pieces and writes your invoice.",
  works_heading: "How the stall works",
  first_statement_title: "Bought from the makers",
  first_statement_text:
    "We buy every piece from the people who make it, or from those who work with them.",
  second_statement_title: "Photographed as it is",
  second_statement_text:
    "We take every photograph ourselves. A one-of-a-kind piece is shown itself, and a small-batch piece shows its batch, as its page says. Nothing is computer-generated or from a stock library.",
  third_statement_title: "Wrapped and boxed",
  third_statement_text: "Each piece goes out wrapped in paper, packed in a card box.",
  close_heading: "Come and look around",
  close_line: "Every piece in the stall, newest first.",
  last_button: "See what's new",
}
type AboutWords = typeof RELEASE_WORDS
type Photograph = Readonly<{ url: string; alt: string }>

/** Six photographs of the seed's pieces, the same six at each call, each under an alt text of its own. */
export async function sixPhotographs(api: AdminApi): Promise<Photograph[]> {
  const { products } = (await api.get(
    "/admin/products?limit=6&order=handle&status[]=published&q=saree&fields=title,images.url"
  )) as { products: { title: string; images: { url: string }[] }[] }
  return products.map(({ title, images }, at) => ({
    url: images[0]!.url,
    alt: `${title}, photograph ${at + 1} of About`,
  }))
}

/**
 * Saves a version of About, live at the storefront's next visit: the release's words with these
 * changes, and six photographs, the seed's unless others are given. Answers what was saved.
 */
export async function saveAbout(
  api: AdminApi,
  words: Partial<AboutWords> = {},
  photographs?: readonly Photograph[]
) {
  const page = {
    words: { ...RELEASE_WORDS, ...words },
    photographs: photographs ?? (await sixPhotographs(api)),
  }
  await api.post("/admin/pages/about", page)
  return page
}
