---
status: accepted
---

# A kind of piece is a Medusa category with its own page, and a listing opens with its trail

The old store sorts its pieces into four kinds: Textiles, Home and living, Art and Jewellery. Each kind is a product category in Medusa, and each has a page at `/shop/<handle>`. Lesson 50's seed made the four categories and put each of the 73 pieces in one. No page showed them yet.

From lesson 51:

- `app/shop/[category]/page.tsx` is the page of every category. A folder named in square brackets takes any one part of an address, and Next.js hands that part to the page as `params.category`.
- `lib/data/category.ts` reads the categories from Medusa's own route, `GET /store/product-categories`, as the old store does. The route answers only the categories that are active and not internal. The list is one cache entry, kept an hour under the `catalog` tag, which a category's change in Admin already drops (ADR 0051).
- `readCategory` looks a handle up in that one list. So an address with a made-up handle asks Medusa nothing and adds no entry to the cache.
- A handle with no category answers the not-found page, and so does a page past a category's last. The status is 200 with `noindex`, as for a missing piece (ADR 0048).
- The stall's one read asks for each piece's categories, and `resolveCatalog` keeps the pieces of the category asked for. The read names the whole relation, `*categories`: Medusa 2.22.7 drops `categories.handle` from its answer and reports nothing. A category's listing costs Medusa no read of its own (ADR 0053). `CatalogQuery` gains `category`, the old contract's name for it.
- A category with no pieces is still a page: the empty state, and "See all pieces" to the shop. The old store's owner decided this on 28 September 2026, because a category empties the day its last piece sells.
- The shop and a category are drawn by one part, `components/listing/listing-page.tsx`. Each page file reads its own catalogue and hands it over.
- Each listing opens with its trail: "Home, All pieces" on the shop, and "Home, All pieces, Textiles" on a category. On a phone the trail is one link to the parent. `components/ui/breadcrumb.tsx` holds shadcn's Breadcrumb parts. They have no behaviour, so the file is written here and the CLI isn't run for it, as with the pagination.
- The phone menu lists the four kinds under New in, by ADR 0041's rule that a row joins with its page. Their names and their order are code, in `navigation.ts`, as in the old store. The header's row from 768 px comes in lesson 52.

## The trail follows DESIGN.md

The old store's code and `DESIGN.md` differ on three points of the trail. This store follows `DESIGN.md`, as it has since lesson 38:

|                   | The old code                   | `DESIGN.md`, and this store      |
| ----------------- | ------------------------------ | -------------------------------- |
| Between two steps | a slash                        | a 16 px dust chevron             |
| The page shown    | kajal at 400                   | kajal at 700                     |
| On a phone        | the words "Back to All pieces" | a 16 px chevron and "All pieces" |

A screen reader still hears "Back to All pieces" on a phone: the two words are in the link, hidden from the eye.

## The old tests

- `tests/e2e/browse/listing.spec.ts`'s category journey runs. Its lines for parts the store doesn't have yet move, unchanged, into a case of their own that waits for slice 4: the listing's form, the filters from twelve pieces, the brand card and the end panel.
- `current-nav.test.ts`'s case for a category filtered by price runs. The file still reads `MENU_NAV`. Lesson 52 brings `primaryNav` and puts the old line back (ADR 0042).
- The store's own tests are `app/shop/[category]/page.test.tsx`, `lib/data/category.test.ts` and `components/layout/page-breadcrumb.test.tsx`. The old store tests these parts through its listing page's tests, which come in round 3 (ADR 0052).
- `tests/e2e/browse/shell.spec.ts`'s menu test opens each kind's row and reads the page's heading. It is the one test that fails when the menu names a category Medusa doesn't have.

## Considered options

- The categories read from Medusa, chosen. The operator renames a category, describes it or adds a fifth in Admin, and its page follows.
- The four kinds as a list in the storefront's code. No read, but a renamed category would need a pull request, and a page would exist for a handle Medusa may not have.
- Medusa filters each category's pieces, with `category_id` on `/store/products`. Each category and each of its pages would be a cache entry and a read of its own, which ADR 0053 turned down.
- The trail as the old code draws it. It would match the old store's pixels and differ from `DESIGN.md`.

## Consequences

- A category the operator adds in Admin has a page at once, and no row in the menu until a pull request adds one. One the operator renames keeps its old name in the menu until a pull request changes it. The owner chose on 2 December 2026 to keep the rows in code, over reading them from Medusa: the header then needs no read on any page, and the old navigation tests pass unchanged.
- A piece in no category shows in the shop and on no kind's page. The six pieces made by hand in round 1 are such pieces until the operator files them.
- The trail has no structured data yet. Its BreadcrumbList comes with the search engines' lesson.
- The end panel after a category's last page, the header's row and the facts a category page could show are in the Issue this lesson opens.
