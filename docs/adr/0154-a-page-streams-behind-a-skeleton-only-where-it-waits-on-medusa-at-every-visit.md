---
status: superseded by ADR 0159
---

# A page streams behind a skeleton only where it waits on Medusa at every visit

Since ADR 0048 a page may block until its reads answer, and fifteen pages do. Until then a first visit draws nothing, and after a press on a link nothing happens. The account's and the orders' pages stream instead, each behind a skeleton of its part (ADRs 0101, 0136 and 0145). On 21 December 2026 the owner asked for skeletons on every page, asked what each choice costs in speed, had it measured, and then chose only the pages where a skeleton pays. This answers Issue 122, item 3. Issue 338 holds the spec.

## Which pages

| Pages                                                                       | From now on                                                                                                           |
| --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| The bag, the checkout, a piece's page                                       | Get a skeleton. Each asks Medusa at every visit: the bag for the cart, the checkout too, and a piece for its stock    |
| Home, shop, a kind of piece, search, Crafts of India, a craft's page, About | Keep blocking. They answer from Next.js's cache, and a skeleton slows the first visit, where new visitors land        |
| Sign in, Register, Confirm, Forgot, Reset                                   | Keep blocking. None waits on Medusa for a visitor who isn't signed in, and each form carries that request's own words |
| The account's and the orders' pages                                         | No change. They stream already                                                                                        |

The rule for a page to come is the same: it streams only where it waits on Medusa at every visit.

## What draws first

- **The boundary goes inside the page.** A page draws what it already knows, and a skeleton stands only where a read's answer goes, at the answer's real size. No route gets a `loading.tsx` of the whole page. The account's pages are built this way.
- **The bag** looks at the bag cookie first, which asks Medusa nothing. With no cookie the empty bag draws whole, as today. With one, the skeleton shows "Your bag", one piece and the summary. The forms' shared state, which holds the status region, the toast and Undo for the full and the empty bag alike, stays in place while a removal empties the bag.
- **A piece's page** draws its trail, photographs, name, craft and place from the cached piece. The price and everything below it stream, and on a sold piece's page the stock line that leads over its price streams too. The price can't come first: with several variants the one the page chooses depends on the live stock. The first part follows the cached answer on whether the piece is sold, since a sold piece's page has no aside over its name. A handle the store doesn't have is refused in the first part.
- **The checkout** draws "Check out" and a skeleton of the order summary and the form, as a first-time buyer sees them. They are khadi shapes and no real fields, so nothing typed can be lost. The mark that gives the checkout its own header is in that first part.
- The bag and a piece's page keep `instant = false`, since the cookie and the address are read outside the boundary. The checkout reads nothing before its skeleton, so its export goes.
- The skeletons are the still ones of `DESIGN.md`, from `components/ui/skeleton.tsx`: no pulse and no shimmer. The box round each is marked busy with a hidden "Loading" line, as on the account's pages, and nothing in it takes the focus.
- A change made on the page never brings a skeleton back: a quantity in the bag, another option of a piece, an address the checkout refuses.

## What the owner accepted

- React shows what streams in no sooner than 300 ms after the skeleton paints (ADR 0101), so a skeleton answers a press sooner and never finishes a page sooner than that.
- The bag: a shopper who has just emptied it may see the skeleton of a full one for a moment, since the cookie stays. With more than one piece the summary moves down on a phone. One piece is a guess at the usual bag, and nobody measured it.
- A piece: its photograph comes about 0.19 s sooner, and Add to bag about 0.13 s later. The page of a piece that has just sold may show the aside for a moment.
- The checkout: on a phone, a shopper whose bag already holds an address sees the form fold into its cards.
- A visitor who is sent on may see the skeleton for a moment, such as a signed-out visitor whose checkout goes to Sign in. The account's pages do this already.
- When Medusa fails partway, the page's error page takes the whole page's place, as today: the store's own with "Try again", and on the checkout "Open the checkout again". On a piece's page that can now happen after the photographs have shown.

## Without scripts

React swaps a streamed part in with a small script inside the page's own HTML. So the store's promise changes, by the owner's choice: a page works **without the store's own scripts**, the files under `/_next/static/`, when they are late or never arrive. Add to bag, the bag's plus and Remove, and the checkout's form still post as plain forms then. A cash order already asks for more: since ADR 0135 its security check needs those scripts, where the store has Cloudflare's keys.

With scripts turned off completely, a streamed part never shows. Such a shopper can still browse the shop, search and read a piece's photographs and name, but can no longer see its price, add it, see a bag that holds something or check out. The owner accepted that.

This narrows what older records say of a browser without scripts. The rest of each stands:

- ADR 0048: the bag, a piece's page and the checkout no longer block until their reads answer. Their HTML still arrives whole, but a browser with JavaScript off never shows the part that streamed.
- ADR 0078: the bag's plain forms change a quantity without the store's scripts, and no longer with scripts off. The pill's buttons still do nothing until those scripts come. With scripts off the buy row no longer shows at all, so there is no pill left for that record to hide there.
- ADR 0079: the bag is no longer drawn whole on the server, so its case with scripts off blocks the store's own scripts instead.
- ADRs 0095 and 0119: the checkout's plain post works without the store's scripts, and no longer with JavaScript off. ADR 0119's cash order without JavaScript had already ended with ADR 0135, where the store has Cloudflare's keys.
- ADR 0114: a piece's page draws the variant that `?variant=` names without the store's scripts, and no longer with none.

ADR 0047 stands whole: the home has no boundary.

## Measured

On the owner's Mac on 21 December 2026, on Next.js 16.5.0, with builds made only to measure. The first table is Lighthouse with Chrome slowed (CPU 3.1x), as the speed budget loads a photograph's page (ADR 0044): the largest paint on a first visit, median of six loads. The budget warns past 2.0 s and fails past 2.5 s.

| Page      | Today  | The whole page behind a skeleton                |
| --------- | ------ | ----------------------------------------------- |
| Home      | 1.71 s | 2.20 s                                          |
| Shop      | 1.77 s | 1.98 s                                          |
| Search    | 1.73 s | 1.97 s, one load at 3.06 s                      |
| Empty bag | 1.66 s | 2.04 s, one load at 2.52 s                      |
| Piece     | 1.76 s | 1.95 s, and 1.78 s with the gallery drawn first |

The second is a press on a link, with the store 300 ms away and Medusa 100 ms slower, median of three:

| Page             | Today                | Close to the design chosen                 |
| ---------------- | -------------------- | ------------------------------------------ |
| Bag with a piece | nothing until 663 ms | skeleton at 29 ms, its lines at 646 ms     |
| Piece            | everything at 520 ms | photograph at 335 ms, Add to bag at 649 ms |

- A prefetch may read the shopper's cookies, by Next.js's docs, so the bag's skeleton is in the browser before the press. A piece's first part depends on its address, so it waits for one trip to the store.
- A piece's page holds 157.8 KB of the store's own script today, of its row's 160. Its skeleton brings that to 159.0 KB, and with the search's 0.9 KB (ADR 0155) to about 159.9 KB. The last figure is a sum and nobody measured it. If the budget reads the page over its row, the work stops and the owner decides.
- **Not measured:** the checkout; a press on a link to a cached page; the first visit to a bag whose cookie is checked; and how much a page moves with skeletons drawn to size. In the build measured, a piece's name streamed too, and here it draws first.

## Tests

- No new dependency, and no new kind of test. The browser tests are the main ones, by the owner's choice. With scripts turned off a streamed page stays on its first draw for good, so a case reads and measures the skeleton with nothing slowed down. The same page with scripts on shows what follows, and that nothing moved beyond what the owner accepted. With the store's own scripts blocked, the whole page shows and its forms work.
- The page tests of the bag and of a piece change how they draw the page and nothing they expect. They gain what a browser can't set up here: Medusa failing partway, and a piece that has sold since the cached answer. The checkout's page has no such test yet, and gets one for Medusa failing.
- Two of the old store's cases come in, left out until now because these pages blocked: the bag's heading over its skeleton, and the place of a piece's phone bar while the rest streams.
- `browse/product.spec.ts`'s case with the page's scripts off adds a piece and then reads the bag, which now streams. It blocks the store's own scripts instead, as `bag.spec.ts` does already. The quantity then shows and its buttons do nothing (ADR 0078), where the case expected no quantity, and its name follows. Add to bag still adds one. The cases with scripts off in `listing.spec.ts` and `type-rail.spec.ts` touch no streamed page and stay as they are.

## Words

**Skeleton** joins `CONTEXT.md`. **Shell** keeps its meaning there, the frame round every page. What Next.js draws of a page before the request is always written in full, "the static shell".

## Considered options

- A skeleton where a page waits on Medusa at every visit, and nowhere else. Chosen by the owner.
- A skeleton on all fifteen pages, as first asked. Rejected: the largest paint came 0.19 to 0.49 s later on each of the five pages measured, and the home and the empty bag went past the budget's warning line.
- A `loading.tsx` for each route. Rejected: it hides what the page already knows, and it puts a page's photographs in a later chunk, behind the scripts.
- A skeleton that shows only after a press on a link and never on a first visit. It built, but `/`, `/bag` and `/shop` sent no bytes and hung.
- Keep the promise to a browser with no scripts at all, with those pages still blocking. Rejected: a piece's page and the checkout would get no skeleton.
- `@next/playwright`, whose `instant()` holds back what streams. The owner approved it, then dropped it: only the checkout would have gained from it.

## Consequences

- The empty bag's speed row still loads the page with no cookie, so no row guards a full bag. The checkout's row waits for slice 57, so none guards the checkout either.
- A page's status is 200 before its reads answer, as ADR 0048 has it, so a skeleton changes no address's status.
- A piece's price, and its facts for search engines (JSON-LD), still come in the page's one HTML answer, after its first part.
