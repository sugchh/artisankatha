---
status: accepted
---

# Search engines read the old store's rules over the store's own pieces

Until lesson 98 the store gave search engines a title, a description and, on a listing, a canonical. A piece's page had only its name, no page had structured data, a link's preview showed no picture, and `/robots.txt` and `/sitemap.xml` answered 404. Lesson 98 brings slice 44 from the old store and fits it to what the store reads today.

- `lib/seo/canonical.ts` holds the canonical and robots rule for every page: a listing as before, and a piece's page canonical to its own path, without `?variant=`, and indexed. Beside it, the social card: `openGraphImage` sets a page's `openGraph` only with a photograph. A piece's page carries its first photograph, described by the piece's name, as the gallery's photographs are. Every other page sets none and takes the brand card, `app/opengraph-image.jpg`, the old store's 1,200 by 630 picture with its alt text.
- A card goes through Next.js's own image path at 600 px, so its address is `/_next/image?…&w=1200`. The old store used 640 px for 1,280, from image sizes of its own; this store keeps Next.js's list, where 1,200 px is the size a large card asks for.
- A lint rule lets `openGraph` be written only in `canonical.ts` and its test, as in the old store: a page's own `openGraph` replaces the brand card whole, so one without an image leaves the page with no card.
- `lib/seo/json-ld.tsx` writes an Organization and a WebSite on the home, a Product with one Offer on a piece's page, and a BreadcrumbList after every trail, from `PageBreadcrumb`, so the trail a shopper reads and the one a search engine reads are one list. `JsonLd` is the one place the storefront writes raw HTML, and its serialiser writes every `<` as `\u003c`, so no piece's name can close the script.
- The Offer's availability is the stock line's (ADR 0076): out of stock at none left, in stock while some are left or nothing caps the count. It names no SKU and no made to order: the store reads neither until its own catalogue (slice 27).
- The Organization names the trade name, the home and the 180 px icon, as the old store's does. `BUSINESS.trade_name` joins the business record for it. The old store's Issue 317 asks for the legal name and the registered address too; they wait for the business record of slice 26, and for the owner's answer on which body sells.
- The sitemap lists the home, the shop, every category a shopper may see and every piece in the stall, with no dates. It lists only a handle a page answers for (`isHandle`): Medusa takes any text as a handle, and an `&` in one would break the file's XML. It reads the cached stall and the cached categories, each of which waits for a request first, so `next build` asks Medusa nothing and a warm request costs Medusa nothing. The robots file reads only the site's address, so the build writes it once. It keeps `/bag`, `/checkout`, `/order`, `/search` and `/api` out and names the sitemap. `/search` is there before its page (slice 42), so no crawler lists it first.
- The home's description is the owner's from the old store: "Handmade craft pieces from India, …".

## Tests

- `lib/seo/canonical.test.ts`, `json-ld.test.tsx` and `sitemap.test.ts`: the old files, with what pins the old store's catalogue answer changed. A piece is the store's own (`lib/piece.fixtures.ts`), a card is 1,200 px wide, a Product has no SKU, and the sitemap's input is the stall's handles. The store's own cases add a piece with no photograph, the three states of the Offer's availability, a piece with no description, and handles no page answers for.
- Cases wait for what they need: a craft's page (slice 41), the search page (42), the deployed store's image loader (33), a piece's variants and made to order (27), the store's own catalogue with each piece's date and stock (28), the information pages (46) and the Blog (70), and a piece's reviews (75). Their bodies name what those slices bring under `@ts-expect-error`.
- `app/brand-card.test.ts`: the old file whole. The lint test's social card cases run.
- `page-breadcrumb.test.tsx` asks for the BreadcrumbList after the landmark. The two listing pages' tests give the site's address to the trail.
- `tests/e2e/browse/search-engines.spec.ts`, the store's own: the home's canonical, its two scripts and the brand card; a piece's canonical, its photograph as the card, its Product and its trail; and the robots file and the sitemap at their addresses. `expectPhotographCard` in `checks.ts` reads 1,200 px where the old helper read 1,280. The old revalidation case that read a craft's page waits for slice 41, where its label said 44.

## Considered options

- Bring the old helpers whole, crafts, search, reviews and the Blog with them. Rejected: none of those pages exists, and code no page calls is code nobody tests in a browser.
- Give the sitemap each piece's date from Medusa's `updated_at` now. Rejected for round 2: the stall and its tests would change shape for a field only the sitemap reads, and slice 28's catalogue brings the old date, the later of the product's and its facts'.
- Leave a sold piece out of the sitemap now. Rejected: the stall doesn't know stock, and reading every piece's stock at each sitemap request costs Medusa a read the shop doesn't make. The shop lists a sold piece too, until slice 28.
- Let crawlers into `/order` and rely on the page's `noindex`, so a shared order link is never listed as a bare address. Rejected for now: the old store keeps it out, and the page needs its owner's token, so a listed address shows nothing (ADR 0101).
- Set the store's own image sizes, so a card is 1,280 px as in the old store. Rejected: it changes every photograph's sizes for the card's sake, and 1,200 px is the size the card asks for.

## Consequences

- A link to a piece shared in WhatsApp or another app shows its first photograph, and every other link shows the brand card.
- The sitemap may list a piece that has sold out, whose page says so, until slice 28.
- A crawler never reads an order page, so it never sees its `noindex`: a link to one that someone posts may be listed as a bare address.
- The robots file's address comes from `NEXT_PUBLIC_SITE_URL` at build, as `metadataBase` does, so a build for one address serves it with that address.
