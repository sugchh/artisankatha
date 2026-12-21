---
status: accepted
---

# Words wait for the store's fonts

ADR 0004 loads Bricolage Grotesque with `display: optional`: a page that paints before the file comes keeps Arial, so that no line moves. A link in the store changes the page without loading it again, so one slow first load left a shopper in Arial for the whole visit. The owner noticed it on 22 December 2026, wants the store's own fonts even where a shopper waits for them, and chose `block` for both files.

## What a shopper sees

- Words stay blank until Bricolage comes, for about 3 seconds at most. Past that they show in the fallback, and change to Bricolage whenever it does come.
- The chalk aside waits for Kalam the same way. Until now it showed first in the device's own cursive. Kalam still isn't preloaded, so on slow 4G the home's aside stays blank for about 0.8 s after the page's first paint.
- A shopper still sees the fallback when a font takes longer than 3 seconds or never comes. It stays Arial, where the device has it, sized to match Bricolage, so the lines hold their places when Bricolage takes over.

## Measured

On the owner's Mac on 22 December 2026, in Chromium, on copies of the store's pages with only the setting changed. The first table is a craft's page at 390 px on a simulated slow 4G, median of five loads:

| Setting                        | First paint | Words in Bricolage          |
| ------------------------------ | ----------- | --------------------------- |
| `optional`, as before          | 1.72 s      | never, in any of five loads |
| `block`                        | 1.68 s      | 1.87 s                      |
| The file inside the stylesheet | 2.20 s      | 2.20 s                      |

- On fast 4G the first paint was 0.56 s with `optional` and 0.57 s with `block`, both in Bricolage.
- With Bricolage held back a second, after the page had painted, the layout shift was 0.0042 at most, on seven pages at 360, 390, 768 and 1,280 px. The budget is 0.05. The old store kept `optional` for fear of this shift.
- **Not measured:** Safari, Firefox and a real phone.

## Considered options

- `block` for both files. Chosen by the owner.
- `swap`. The words can be read at once, and Bricolage takes over when it comes, but every slow first load shows Arial and then changes. The owner would rather the shopper waits.
- `optional`, as before. Rejected: the fallback stays for the visit.
- The file inside the stylesheet, so that it can't come late on its own. Rejected: words came 0.33 s later than with `block` on slow 4G, `font-src` in the security headers would have to allow `data:` (ADR 0105), and a changed style would make each shopper fetch the font again.

## Consequences

- This replaces ADR 0004's line on `display: optional`. The rest of that record stands.
- One old case changes, by the owner's choice: `fonts.test.ts`'s "swap in Kalam, and keep Bricolage optional (ADR-181)" now expects `block` for both.
- The files, the preload and the font budget stay as they are, and no package is added.
