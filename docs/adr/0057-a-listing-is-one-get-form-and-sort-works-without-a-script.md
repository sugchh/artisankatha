---
status: accepted
---

# A listing is one GET form, and Sort works without a script

Until lesson 53 a listing had one sort order, the newest first. The shared package already read `sort` from an address (lesson 50), and no page used it. The old store offers three sort orders: Newest, Price, low to high, and Price, high to low.

From lesson 53:

- `lib/catalogue.ts` sorts. `CatalogQuery` gains `sort`, the old contract's name for it. The newest first is the stall's own order. By price, two pieces at one price go by name, as in the old store's resolver, so a listing has one order however often it is read.
- The whole listing is sorted before a page is cut from it. So page 2 by price goes on where page 1 ended.
- A listing's cards, its count and its pages sit in one `<form>` with no `method`, whose `action` is the listing's own path. A form with no method is sent with GET: the browser asks for the path with the form's fields as the query. So every sort order is an address: `/shop?sort=price_asc`.
- `components/listing/sort.tsx` writes Sort as `DESIGN.md` draws it for a page without scripts: a `<details>` whose summary is the pill, over the three sort orders as radios named `sort` and a "Sort" button. It is a Server Component, so none of it goes to the browser as script.
- The form is plain HTML. A submit is a full page load, the same with the page's scripts on or off, and the listing adds no script: the shop's own JavaScript stays at 147.3 KB.
- A submit names no page, so a new sort order starts on the first page. Each page's link keeps the sort order.
- A sort order the store doesn't offer reads as the newest first (lesson 50's rule for an address). A listing with any `sort` in its address points its canonical at its bare path and asks not to be indexed (lesson 50's rule too).
- `components/ui/choice.tsx` holds the store's radio and checkbox as native inputs, drawn by `DESIGN.md`. The radio's dot is drawn with an edge, where the old store fills it. In forced colours a browser ignores a page's own colours: a fill goes back to none, and an edge takes the text's colour. Measured in Chrome with forced colours emulated, the dot shows.
- Each radio's label names it twice: it wraps the radio, and its `for` is the radio's `id`, which comes from React's `useId`. React forbids `useId` in an async Server Component, and `Sort` isn't async. Under Cache Components a page a shopper has left stays in the document, hidden, so an id written by hand could be in the document twice.

## The slice is two lessons

The old store's Sort applies the moment a sort order is chosen: the pill opens a bottom sheet below 1,440 px and a menu from it. That is a Client Component, shadcn's Dropdown Menu and the Sheet's bottom side, with two browser journeys. It comes in lesson 54. Until then every shopper uses the list this lesson writes, with its "Sort" button. The old store shows that same list to a shopper without scripts, and to every shopper until the page's scripts have run.

## The old tests

- `tests/e2e/browse/listing.spec.ts`: "with the page's scripts off, Sort is a form whose submit sorts" runs. `cards()` looks inside the form again, as in the old file, and the category journey's line for the form's `action` is back in it.
- The old case "the server writes the filters and sort as one plain GET form, whole" is two cases now. Sort's six lines run. The filters' three lines wait for slice 4's filters, unchanged.
- The two journeys of the pill's sheet and menu wait for lesson 54.
- `components/ui/control-edges.test.tsx`'s case for the checkbox and the radio runs. It was marked for slice 57, and the radio came sooner.
- The store's own tests: four cases in `lib/catalogue.test.ts`, `components/listing/sort.test.tsx` (three of its lines are the old listing test's own lines for Sort), cases in the two page tests, and one browser case that sorts with the page's scripts on and reads two pages. The old `listing-page.test.tsx` comes with round 3's catalogue answer (ADR 0052).
- `CONSTRAINTS.md` counts 113 cases that wait, where it counted 115.

## Considered options

- One GET form with the sort orders as its fields, chosen. The old store does the same (its ADR-163).
- Next.js's `<Form>` in place of the plain form, as in the old store. A submit then changes the page without a full load. Measured on a production build, the shop's own JavaScript went from 147.3 KB to 154.2 KB as served, in a row of 155 KB. Of the 6.9 KB, `<Form>` is 1.1 KB. The rest is a second copy of `next/image`'s code: the bundler writes one file with `next/image` and `<Form>` for the shop, and a page that the shop prefetches still brings the file with `next/image` alone. Lesson 54's pill needs a submit without a full load. It decides then between `<Form>` and a few lines of its own on the router.
- Three links, one for each sort order. They need no form. But the filters come as fields of this same form in slice 4, and a link would then have to carry every ticked box in its address.
- A native `<select>` with a button. `DESIGN.md` draws a pill with a list, and the old store removed its select.
- A form that submits when a radio changes. An arrow key on a radio chooses it, so a keyboard shopper would sort on every key press. The `forms` guide of `modern-web-guidance` rules it out: a change to a radio never submits without a press on a button.
- Sorting in Medusa, with `order` on `/store/products`. The storefront sorts the cached stall until round 3's catalogue route (ADR 0053). Medusa's docs show no way to order products by price, and Medusa works out the price a shopper pays as it reads a product.

## Consequences

- The newest first is the moment Medusa saved a piece. The old store's is the day the piece's batch arrived, with the pieces of one day by the moment they were saved. The batch comes with slice 36 (Issue 130, item 5).
- A craft's page of the old store lists its sold pieces last under each sort order. That waits for stock and for the crafts' pages (slices 27 and 41).
- A submit loads the page afresh. The header and the footer are drawn again, the keyboard's focus starts from the top, and a screen reader reads the page's title, which doesn't name the sort order. Lesson 54's pill keeps the focus, and the Issue asks how a sort is announced.
- `<search>`, HTML's landmark for search and filter controls, isn't used yet. A sort alone filters nothing. It comes with the filters.
- Everything inside the form is now part of it. A button in a card would submit the listing, and a second form inside this one is invalid HTML: the browser drops the inner form and sends its fields with this one, in the address. So a card holds no form control, and a control that changes something, such as a later "Add to bag", stands outside the listing's form. The lesson's security pass named this.
- A field of a listing's form carries only what anyone may read in an address: a sort order, and later a filter's value, a search and a page. It never carries anything about the shopper.
- The toolbar stands 32 px under the page's heading, where the count stood 12 px under it, as the old store places it.
