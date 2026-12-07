---
status: accepted
---

# The phone's buy bar sits in the buy row's form, and takes its own room

The old store pins a buy bar to the foot of a phone's screen on a piece's page (its ADR-142, ADR-194 and ADR-195): below 768 px, cotton under a jute rule, 12 px round one large button, 76 px in all. It reads "Add to bag, ₹4,800", or an outline View bag once the bag holds all the stall can sell, and from 768 px there is none. It is hidden while a sheet or a dialog is open. It takes its own room after the page's end, so it never covers the footer at any text size, and its height joins the root's bottom scroll padding, so the browser scrolls a focused control clear of it. `DESIGN.md` describes the same bar.

- `components/commerce/buy-bar.tsx` draws the bar's track and frame as the old store does. Below 768 px the body is positioned, the track spans it, and the track's first box is as tall as the body, so the bar's own place is after the body's end. The bar sticks to the foot of the screen within the track. Nothing between the body and the bar may be positioned below 768 px.
- The bar sits inside the buy row's form, in its Client Component. The old store drew it on the server, outside the row's island, and its button named the form by an id in its `form` attribute. Here the bar's button is a second submit button of the same form, so it posts the same piece, variant and quantity with no id. Two pieces' pages can both be in the document, one of them hidden, since Next.js keeps a page the shopper left (ADR 0048). The form's `onSubmit` reads which button sent it, so the bar's control takes the focus back as the drawer closes, as the old row's `fromBar` did. A bar not shown at this width, as on a phone turned on its side, has no boxes, and the row's control takes the focus.
- While an add is on its way the bar's button says Adding with the spinner, as `DESIGN.md`'s Loading rule asks of every button. The old bar kept its words. The form drops a second press from either button.
- The page passes the row the price as it writes it, `formatINR(piece.price)`, so the shared package stays out of the row's script. A price longer than the pill breaks inside it, as `DESIGN.md` asks of a label, and the button keeps the row's measure on a phone turned on its side.
- theme.css registers `--buy-bar-height` and sets it to the bar's height on one line, `calc(4.75em + env(safe-area-inset-bottom))`, which grows with the root's text, while a shown bar is in the document below 768 px. A bar in a hidden page doesn't count: React hides such a page with an inline `display: none !important`, which the rule's `:not()` matches. The root's `scroll-padding-block` is 16 px at the top and the bar's height and 16 px at the foot. The top's 16 px stays until the header's row is pinned (slice 23).
- theme.css names the state "a sheet or a dialog is open" as the variant `overlay-open`. The bar fades out in 200 ms under it, easing in, and back in as it closes, easing out, by `DESIGN.md`'s motion rule.
- The old `product.spec.ts`'s case of a client link runs whole. Its other two bar cases read the line over the button, the saree's chosen option or the bedspread's terms, which wait for slice 27 (the learner's choice on 7 December 2026). Two cases of the store's own stand in on the ivory saree, which has one variant, and the diary, which takes a quantity. At 200 % text the header runs wider than a phone (Issue 137, item 4), so the page's end is read at 150 %. The old `bag.spec.ts`'s phone sheet case reads the drawer's two notes, so it waits for slice 49. The old `add-to-bag.test.tsx`'s case of the form's id for the bar becomes two cases that find the bar inside the form.

## Considered options

- The bar inside the buy row's form, chosen. No id joins two components, the bar posts the quantity the row shows, it shares the row's waiting state, and a hidden page's form can't take its press.
- The bar on the server, outside the row's island, with the form's id in its `form` attribute, as in the old store. Rejected: the id must be unique in a document that can hold two pieces' pages, the page and the row share it as a contract, and the focus needs a lookup across the page to find the bar again.
- A bar fixed to the screen's foot with padding at the page's end. Rejected: the padding is a guess at the bar's height, which enlarged text makes wrong, and the old store's track takes the bar's real room.

## Consequences

- The row's Client Component draws the bar, and grows by about 40 lines and no request.
- A refusal shows under the row's button, which may be off the screen when the bar sent the add. Only a screen reader hears it then (Issue, item 1).
- Every browser case that looks up "Add to bag" or "View bag" in the main content on a phone finds the bar's too: a case names the row's button exactly, and the row's View bag first.
