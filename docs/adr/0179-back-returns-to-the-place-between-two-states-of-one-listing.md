---
status: accepted
---

# Back returns to the place between two states of one listing

ADR 0165 has Back return "to the page before, at the place it was left", and accepts that it can stop short when the page it leaves is shorter. Measured on 24 December 2026, that was no rare case, and it was not the only miss. The owner was shown it in Chrome and asked for the fix.

## What a shopper saw

On a build of `main`, from far down the results for "kantha":

| Then, before Back                   | Landed            |
| ----------------------------------- | ----------------- |
| A search for "Dhokra", ten pieces   | 339 px too high   |
| A search for "saree", 17 pieces     | 426 px too low    |
| A search with no match              | 856 px too high   |
| The second page, at a phone's width | 2,227 px too high |
| A phone's search screen             | 2,143 px too high |

- It missed on every try when Back came a moment after the page was ready, at full speed too. Pressed at once on a fast Mac, it could land right.
- Back from another page of the store landed right: All pieces to a search, or a listing to a piece.

## Why

On Back the browser goes to the place at once. Between two pages of the store the old one is on the screen by then. Between two states of one page React draws the old results a moment later, 10 to 60 ms. So the browser looked for the place in the results being left. Shorter ones cut it off at their end. When both held the same piece, the browser followed that piece to where it stands in the old results, which could be too far.

## How it is built

- `KeepPlace`, an island in every listing, on a search with no match and on the search screen, makes the page 100,000 px tall from the press of Back until the old results are drawn. The browser then finds the place, and nothing cuts it off.
- It listens in the capture phase, before Next.js's own listener, since React can draw as soon as that one ends.
- It takes a new key at each draw of its listing, as the search screen does (ADR 0165). Its leaving says that the old results are there. The address can't say so: it changes before them.
- The room goes in a microtask after that draw. React takes the old island out before it puts the new results in, and a page measured in between is short again. The phone's search screen showed this.
- A press that ends on the same results makes no room: Forward straight after Back, or Back over "Skip to content". Without that check 97,000 px of empty page stayed.

## Measured

- Exact at 36 places between three pairs of searches, at full speed and with the CPU slowed four times.
- 0.13 KB more script on a listing and on the search page. No other page changes, a piece's included.

## Considered options

- Room until the old results come, chosen.
- To turn the browser's scroll anchoring off as well. In a trial that seemed needed. In the store nothing missed without it.
- To save each place and scroll to it once the results come. More script, and the store would do what the browser does already.
- The island on every page (`shell-islands.tsx`). A piece's page has 0.1 KB of script left, and needs none of this.

## Consequences

- This replaces ADR 0165's consequence that Back can stop short, and ADR 0176's on the same. ADR 0176 also says that five across makes it a little worse. For the same piece, five across missed by less than four.
- The older case of Back from a search goes back to 1,400 px again, as before ADR 0176.
- After a reload the browser has to fetch the old results again. Until they come the page is empty at the place, where it showed the end of the results being left. On a line with 1.5 s of delay that lasts 1.5 s.
- An error, or a page of results that doesn't exist, has no island. Back from there is as it was.
- Tested in Chromium. No test here runs in Safari or Firefox.
