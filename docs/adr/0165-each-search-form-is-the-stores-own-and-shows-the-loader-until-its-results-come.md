---
status: accepted
---

# Each search form is the store's own, and shows the loader until its results come

ADR 0155 chose Next.js's `<Form>` so that a search changes the page without a reload. It was built in pull request 346 and closed without a merge. Then every page got the loader (ADR 0159), and a piece's page came within 2 KB of its limit on script. On 22 December 2026 the owner asked for the search again, was shown both ways measured, and chose a small form of the store's own.

## What a shopper sees

- A search from the header, from the search page or from the "page not found" page changes the page in place, and Back returns to the page before, at the place it was left.
- At Enter the header's field empties, the keyboard's focus goes to the main landmark, where "Skip to content" leads, and the loader shows until the results come. The results open at the top.
- The loader shows for a search made on the search page too. It covers the results, a ticked filter's mark included, and the footer. The header stays over it, however the page was scrolled, and on a phone it comes back in place of the search's start.
- "Did you mean Kantha?" stays a link, a sort and a filter keep the page in place (ADR 0159), and a search with an empty field opens the search's start, as before.
- Until the store's scripts run, or when they are blocked, each form is the plain GET form it was.

## How it is built

- `SearchForm` in `components/layout/shell-islands.tsx` asks the router for the results' address, as Sort and the filters do (ADRs 0058 and 0066). That file was `pinned-row.tsx`. It holds three small islands that every page loads, since a file of its own costs each page 0.5 to 0.9 KB more.
- Typing in a field fetches the search page's shell ahead, and the page's loader with it, so from another page the loader stands at once. A focus would do so sooner, but one that comes before the scripts run is missed.
- On the search page Next.js draws no loader for another search, because the page is there already. So `app/search/layout.tsx` puts a second one, `SearchLoader`, first in the page, hidden. The form marks itself with `data-searching` while its search waits, and CSS shows the loader by that mark, as the header reads the checkout's (`lib/layout.ts`).
- The page under it is invisible and keeps its height. Taken out of the page instead, it lost the shopper's place: Back from a search made at the end of 24 pieces opened 2,558 px higher.
- A tick and a radio's dot showed themselves with `visibility: visible`, which shows through an invisible page. They now hide while unticked and take the page's visibility otherwise (`components/ui/choice.tsx`).
- Next.js opens the results at the top, but not when the start of the page left is still on the screen. There the form brings the window to the top itself, so Back from such a search opens at the top, at most a header's height from the place.
- Nor does Next.js move the window for the search that the address holds already, since to it nothing changes: from far down the results for "kantha", "kantha" again emptied the field and did nothing else. The form brings the window to the top there too. It compares the terms and not the addresses' text, because a link from another site may write a space as "%20" where a form writes "+".
- An error, or a page of results that doesn't exist (`/search?q=kantha&page=99`), takes the search page's place at its own address, and Next.js keeps it there until the path changes. So there, and while a first search is still on its way, the form loads its results as a plain one does. The spec review found this: without it every further search changed the address and nothing else.
- Back from a search that failed kept the error for the same reason. So the error page (`app/error.tsx`) follows the search in the address and gives way when it changes, after a sort or a filter that failed too.
- On a slow connection the "page not found" page stands for a moment after a press of its Search button, with its field emptied. A second press then searched for nothing and took the first one's place. While a search waits, a press with no word does nothing.

## Measured

On the owner's Mac on 22 December 2026, on Next.js 16.5.1, in production builds with nothing slowed. The script is the store's own on a phone's first load, with the home's script that a fast connection fetches too (ADR 0159).

| Page          | Before   | `<Form>` | The store's own | Row    |
| ------------- | -------- | -------- | --------------- | ------ |
| A piece       | 159.6 KB | 160.5 KB | 159.8 KB        | 160 KB |
| Home          | 149.4 KB | 150.3 KB | 149.5 KB        | 155 KB |
| Shop          | 151.1 KB | 152.0 KB | 151.3 KB        | 155 KB |
| A craft       | 151.0 KB | 151.9 KB | 151.2 KB        | 155 KB |
| A search      | 151.1 KB | 152.0 KB | 151.3 KB        | 155 KB |
| The empty bag | 155.0 KB | 155.9 KB | 155.2 KB        | 170 KB |

- In a file of its own the same form cost 0.9 KB on every page, as `<Form>` does.
- The last three fixes, for the same search again, Back from an error and the second press, add 88 bytes to every page: a piece's page is at 159.9 KB.
- An island in the search page's layout cost a phone's every page 3 KB, since the header's search icon fetches that layout ahead. So the layout holds none, and the second loader is CSS.
- Another search from the results took 0.06 to 0.13 s, where the reload took 0.34 s. From another page it takes 0.36 to 0.40 s, about what the reload did: React shows what follows the loader no sooner than 300 ms after it (ADR 0159).

## Tests

The store's own cases are in `browse/search.spec.ts`, at a phone's and a laptop's width, and Back from a search that failed is in `app/error.test.tsx`, inside Next.js's own error boundary, since no journey can make a search fail on the browser tests' stack. Those of new behaviour failed first. Those of what already worked went red on deliberately broken copies: a form with no address, a field with no name, a mark that never clears, a footer left standing, results taken out of the page, and a jump to the top at every Enter. No old case changes, but for a file's new name in a comment of `header-scroll.spec.ts`.

## Considered options

- `<Form>`, as ADR 0155 has it. It can take a piece's page over its limit, a search from the results shows nothing while it waits, and the header's field keeps its word and the focus.
- The old results in place until the new ones come, as a sort does. Rejected by the owner: on a slow connection nothing says that a search is on its way.
- The focus at the top of the page, before "Skip to content", as the reload left it and ADR 0155 kept it. The owner now chose the results, which saves a keyboard the header's links at each search.
- The word left in the field until the results show, as ADR 0155 has it. The owner chose Enter. When a connection drops, the word is typed again.
- The loader for "Did you mean" too. It would need an island for a wait that the loader itself would make longer.

## Consequences

- This replaces ADR 0155's parts on `<Form>`, on when the header's field empties and on where the focus goes. That a search changes the page in place stands.
- A piece's page has 0.1 KB left in its row on a fast connection. The next script on it needs another one trimmed first.
- At an address that no page of the store has, such as `/no-such-page`, a search still loads its results as a new page. Next.js does that for every way out of that address. The owner accepted it on 21 December 2026.
- Back can stop short of the place when the page it leaves is shorter: the browser goes back to the place while that page can still be there. A listing's second page does the same today: 11 of 12 tries from the end of 24 pieces. The reload stopped short too, at the end of the loader's page (ADR 0159).
- No package is added.
