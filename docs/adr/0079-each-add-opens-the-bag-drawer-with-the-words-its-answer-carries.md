---
status: accepted
---

# Each add opens the bag drawer, with the words its answer carries

The old store confirms each add with a drawer (its ADR-144): from 768 px a drawer from the right, below it a sheet from the foot with a grabber, both over the scrim. It says "Added to your bag", shows the line just added and the bag's subtotal with its count, then Checkout, View bag and Keep browsing. Every word arrives with the add's answer, written on the server. Until lesson 76 this store confirmed an add with the header's count and a line under the button, "1 in your bag", from round 1.

- `addToBag` answers `{ ok: true, drawer }`. `drawerView(piece, bag)` in `lib/bag.ts` writes the drawer's words from the cart Medusa answered after the write: the piece's name and first photograph, "Quantity 2" and the line's total, "Bag subtotal, 3 pieces" with the subtotal, and the phrase the drawer's status region says once it has opened, "Added. Subtotal ₹2,250.". An answer without the piece's line throws, so it sets no cookie, as before.
- `components/commerce/bag-drawer.tsx` draws the drawer on shadcn's Sheet. `sheet.tsx` gains the right side `DESIGN.md` names (at most 27.5rem wide, 16 px open corners), and its grabber is marked `data-slot="sheet-grabber"`, which the old tests look for. The drawer reads the width with `useMediaQuery("(width >= 48rem)")`, theme.css's `md`, as it mounts and while it is open.
- The heading takes the focus when the drawer opens. When it closes, the focus goes back to the buy row's control as the add redrew it: Add to bag, or View bag once the bag holds all the stall has. View bag and Checkout close the drawer as they navigate, as the menu's links do: Next.js keeps a page the shopper left in the document, hidden (ADR 0048), and a drawer left open there held the focus and hid the checkout from the accessibility tree in a rehearsal's journey.
- The buy row fetches the drawer's module when a shopper points at Add to bag, focuses it or presses it, so Base UI stays out of the piece page's first load, as in the old store. A fetch that fails leaves the page as it is, and the add's own answer still shows. The menu's `useOnDemand` reloads the page instead, which could cut off an add's post on its way.
- The line under the button goes, by the learner's choice on 7 December 2026 (Issue 185, item 7). The drawer confirms each add, the header counts the bag, and the words beside the quantity's pill say "Your bag holds 1." where the stop depends on it, as in the old store.
- What the old drawer shows beyond that waits for its slice. The note on free delivery needs the threshold, which Medusa's shipping option holds as a price rule (ADR 0007). It comes with the bag page, slice 49, which shows the same sentence. The note on cash on delivery needs each piece's facts (slice 27) and the cash limit. The piece's craft and place, its option and a written alt need slice 27, and the pause notice slice 47. Until then the drawer's photograph has an empty alt, since the piece's name stands beside it. It is a 64 by 80 px thumbnail in both layouts, through `Photograph`, where the old drawer's is 80 by 100 px.
- The old `bag.spec.ts` cases of a second copy refused and of two shoppers who hold the last piece turn on. Its quantity case reads the note on free delivery, so it now waits for slice 49. Its drawer cases read the craft and place, both notes and the phone's buy bar, so the store's own drawer case in `product.spec.ts` stands in. The old `add-to-bag.test.tsx` comes whole with its case that shows nothing under the button after an add. The old `actions/bag.test.ts` comes whole with the bag page, since most of it tests that page's changes.

## Considered options

- The add's answer carries the drawer's words, chosen, as in the old store. One request, and the words come from the cart Medusa answered after the write.
- The drawer reads the bag after the add. Rejected: a second request, and a moment with an open drawer and no words.
- The drawer in the piece page's first load. Rejected: Base UI and the drawer would weigh on every piece page, which the speed row counts, where the old store fetches them on demand.

## Consequences

- Without a script, nothing on the page a plain post loads confirms the add: the header's count streams in by a script, and the line under the button is gone (Issue 185, item 2). The bag page, drawn whole on the server, shows the piece, and the store's own case with scripts off reads it there.
- While the drawer is open, Base UI hides the page under it from assistive technology, so a browser case closes it before it reads the buy row or the header.
- The drawer's Checkout goes to the checkout, which sends a shopper who isn't signed in to Sign in, as the bag page's Checkout does.
