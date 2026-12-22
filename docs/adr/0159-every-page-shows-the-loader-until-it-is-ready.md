---
status: accepted
---

# Every page shows the loader until it is ready

ADR 0154 planned skeletons for three pages and left the rest to draw nothing while they wait. On 22 December 2026 the owner discarded skeletons, drew a loader (the artifact "Haat loading") and asked for it on every page. Nobody had built ADR 0154, and Issues 338, 340, 341 and 342, which held it, were closed the day before. This record replaces it.

## The loader

- The mark at 72 px, its ring of 20 stitches sewing itself round once in two seconds, alone in the middle of what the screen has left under the header. It has no words, and a screen reader hears "Loading". Under reduced motion the ring stands whole and still.
- The header stays, so a shopper can go elsewhere, and the footer starts below the screen. The checkout's loader carries the checkout's marker, so its header is the reduced one from the start and it has no footer.
- The loader brings the window to the top as it takes a page's place after a press. Next.js does that only once the next page is ready, so without it a press from far down a listing showed the footer and no loader.
- The loader hides whatever comes after it in the page. React hides a page the shopper leaves, but not a part of it that streams in after the press. So a press before a first page was ready left that page under the loader, for as long as the next one took. GitHub's first browser run on pull request 355 found it.
- `Mark` in `components/layout/mark.tsx` draws it and the lockup's mark from one set of shapes. `PageLoader` in `components/feedback/page-loader.tsx` places it.

## How every page gets it

- Next.js draws a folder's `loading.tsx` when a shopper moves between the folder's own ways on, and not when they move deeper inside one of them. With one file at the top, a move from Your orders to Addresses would show nothing. So each folder under `app/` with more than one way on has its own, and `app/loading.test.ts` names one that doesn't.
- So a first visit to a page inside a folder draws the top loader and then the folder's own in the same place, 3 to 40 ms apart on the owner's Mac. The page itself comes no later for it.
- No page exports `instant = false` any more: each has the loader to show.
- `next dev` checks each page that waits for a `loading.tsx` in the page's own folder, and reported 16 of the 28 looked at, though each shows the loader of a folder above. So `next.config.ts` sets `instantInsights.validationLevel` to `manual-warning`: the check runs only for a page that exports `instant`. A build has no such check.
- The dev server fetches no link ahead, so a press there often keeps the old page until the next is ready. Look at the loader on a build.
- The pages of the account and of an order lose their skeletons and the boundaries round them, and `components/ui/skeleton.tsx` is gone. Admin's own skeleton comes from Medusa's kit and stays.
- About, Help, the policies and the not-found page wait for nothing, and open on the loader all the same: React sends a part this large after the loader, in the same answer. The owner asked for every page.
- A sort, a filter or another option of a piece keeps the page in place while the new one comes, as before. The loader is for a page, not for a change to one.

## What the owner accepted

Before choosing, the owner was told what every page costs, with ADR 0154's measurements:

- React shows what streams in no sooner than 300 ms after the loader paints, so a page never finishes sooner than that, a cached one included.
- A page's photographs wait behind the loader. The home's lead photograph is no longer preloaded in the page's `<head>` (ADR 0047).
- With JavaScript off, every page stays on the loader for good. With only the store's own scripts late or blocked, each page shows and its plain forms post.

## What it changes in older records

The rest of each stands.

- ADR 0047: the home has a boundary now, the loader's.
- ADR 0048: no page blocks. Its status codes stand.
- ADRs 0078, 0079, 0095, 0114 and 0119: what they promise a browser with JavaScript off now holds only while JavaScript runs and the store's own scripts don't. The rules that hide a control from a browser with no scripts (`@media (scripting: none)`) stay in the code with no page left to act on.
- ADRs 0101, 0136 and 0145: the loader stands where their skeletons did.
- ADR 0155, not built yet: a search shows the loader between Enter and the results, where that record says nothing changes.

## Measured

On the owner's Mac on 22 December 2026, on Next.js 16.5.1, with Lighthouse and Chrome slowed (CPU 4x), as the speed budget loads a page (ADR 0044): the largest paint on a first visit, median of three loads. The budget warns past 2.0 s and fails past 2.5 s, and for a policy page past 1.8 and 2.25 s.

| Page              | Before | With the loader |
| ----------------- | ------ | --------------- |
| Home              | 1.69 s | 2.13 s          |
| Shop              | 1.72 s | 1.98 s          |
| A craft's page    | 1.75 s | 2.06 s          |
| A piece           | 1.76 s | 2.00 s          |
| Search            | 1.72 s | 2.00 s          |
| Empty bag         | 1.65 s | 1.95 s          |
| Sign in           | 1.64 s | 1.95 s          |
| Your orders       | 1.93 s | 1.93 s          |
| Delivery, returns | -      | 1.93 s          |

- The speed budget passes on all 18 rows. It warns on three: the home, a craft's page and the policy page.
- The loader itself paints at 1.6 s on every page, and the page takes its place 0.33 to 0.43 s later. The most of that is React's 300 ms.
- Your orders streamed behind a skeleton before, so it is no slower.
- One home load of the first run took 10.2 s while another session's tests filled the Mac. Three first loads after a fresh start, with nothing else running, took 2.11 to 2.14 s.
- The loader added 0.7 KB of the store's own script to each page when this was measured, and adds about 0.1 KB now (below).
- Measured again the same day with ADRs 0158, 0160 and 0161 under it, the budget still passes on all 18 rows, and warns on 13. Most of those are 2.00 to 2.06 s, up to 0.1 s later than above. The two runs didn't take turns, so this can't say how much of that is the header or the fonts. A craft's page is the slowest, at 2.06 to 2.20 s. Addresses read 2.45 s in that run and 2.00 s over six loads after it.
- On a fast connection a piece's page is still arriving when its scripts start. Next.js then often fetches the shared frame again through the home's link, 8 KB, and with it a script of the home's, 1.2 KB. That took a piece's page over its row on GitHub, 160.3 KB of 160, after a first run at 159.1. So `StartAtTop` moved into `pinned-row.tsx`, which every page loads: in a file of its own its 275 bytes cost 728, headers included. A piece's page now holds 158.4 KB, or 159.6 with the home's script (45 loads, one at a time).
- With three pages loading at once, 6 loads of 30 fetched the frame through the search's link too, which makes 162.6 KB. The budget loads one page at a time and reads the middle of three loads, and none of the 45 did it. A piece's page still has no room for another script.

## Tests

- `page-loader.test.tsx` and `app/loading.test.ts` hold the drawing and the places. `browse/loading.spec.ts` and `account/loading.spec.ts` read the loader with JavaScript off, where a page stays on its first draw, and after a press on a link whose page is held back.
- Old cases that change: the skeleton's case in `confirmation-page.test.tsx`, `order-view-page.test.tsx` and `pending-page.test.tsx`, and the static shell's heading in the last, expect the loader alone. `account-details-page.test.tsx` reads the page once its reads have answered, not its static shell.
- The cases with JavaScript off in `listing.spec.ts`, `type-rail.spec.ts` and `product.spec.ts` block the store's own scripts instead, as `bag.spec.ts` does. The type rail's no longer expects All types to be hidden, and the piece's expects a quantity whose buttons do nothing (ADR 0078).
- In the speed budget every row takes its largest paint from the load with Chrome slowed (ADR 0044), seven rows more than before. The slowest of GitHub's four speed jobs loads for about 500 seconds where it loaded for 330.
- The browser tests' shared checks (axe, the page's width, enlarged text) wait for the page to take the loader's place, or they would read the loader and pass. `bag.spec.ts` compares the scripts of a full and an empty bag with no link fetched ahead.
- `browse/loading.spec.ts` holds back React's own script, `$RV`, to put a page's parts in place after the press. If a new React names it otherwise, nothing is held and the case fails.
- Three cases in `search.spec.ts` and `shell.spec.ts` that pressed a link in the header as soon as a page opened now wait for the page.

## Considered options

- The loader on every page. Chosen by the owner.
- The loader only on the pages that ask Medusa at every visit: the bag, the checkout, a piece, the account and the orders. Recommended for speed, and not chosen.
- Skeletons (ADR 0154). Discarded by the owner.
- One `loading.tsx` at the top. Rejected: a move inside the account, the shop, the crafts or the policies would show nothing.

## Consequences

- A reload, or the browser's Back from another site, gives a shopper their place on a page back while only the loader stands there, so a long listing opens no further down than the loader's own page is tall. On a laptop's `/shop` a place at 900 px came back at 591. Back inside the store keeps the place, and a link to a part of a page, such as `/help#wheres-my-order`, still lands on it.
- A page opened at one of its parts needs help to land there. The browser looks for the part until the page has loaded, and React can show the page in place of its loader up to 300 ms later. So Help, the policies and the crafts' pages draw `LandOnPart` (`components/layout/land-on-part.tsx`), which goes to the part once it is on the page. Found on 22 December 2026, when GitHub's browser tests missed a part in two runs of pull request 365: with the page 200 ms behind its loader, every load missed.
- While the loader stands after a press, the browser's tab has no title: Next.js sends it with the page. A title in the loader would stay in a first visit's `<head>` beside the page's own, so it has none.
- A press on a link shows the loader at once when Next.js has fetched the link ahead, which it does as the link comes on the screen. A press before that waits for the store's first answer.
- A page that still waits when its scripts run, such as a full bag, fetches the shell a second time with the first link it fetches ahead: about 7 KB, and a script of the home's of 0.5 KB. It asks Medusa for nothing more.
- A case that reads a page straight after opening it waits for the page first: until then the page's one status region is the loader's.
