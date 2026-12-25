---
status: accepted
---

# The lightbox shows each photograph as large as the whole screen holds it

The lightbox held every photograph to a square of up to 620 px (ADR 0069). At 1,440 by 820 a 4:3 photograph took 24 percent of the screen. On 25 December 2026 the owner said the gallery "is so small, when opened, it should be full screen". They tried three galleries on the piece's own page and picked A, the whole photograph edge to edge, "for all screen sizes". They then tried A with thumbnails in three empty spots, and chose it without: "go with A, i didnt like others".

## What a shopper sees

| Screen                                                    | The photograph                                      | The controls                                                                     |
| --------------------------------------------------------- | --------------------------------------------------- | -------------------------------------------------------------------------------- |
| Wider than tall by 6 to 5, from 35rem wide and 20rem tall | the screen's whole height, between two 9.5rem sides | left: its place, Previous, its caption; right: Close, Next, the zoom             |
| Any other, so a phone held upright                        | the screen's whole width                            | over it: its place, the zoom from 768 px, Close; under it: its dots, its caption |
| Zoomed, on either                                         | the whole screen, up to four times its whole size   | on it, each on kajal of its own; the dots and the caption wait                   |

- A 4:3 photograph takes 76 percent of a 1,440 by 820 screen, and 35 percent of a 390 by 844 phone's, where it took 24 and 31.
- A photograph too wide or too tall for the room stops at its other two sides. It is always whole, with nothing on it, until it is zoomed.
- A click zooms to twice, and a second one back. It took a double click. A mouse drags a zoomed photograph, where it had the wheel and the scrollbar alone. A finger pinches, double taps and swipes as before.
- The ground is solid kajal, where 92 percent let the page show through. The photograph's edges meet the screen's, so it has no corner.
- The piece's name isn't written on the lightbox any more: the page under it says it, and the dialog still carries it for a screen reader.

## How it is built

- `theme.css` has a variant of its own, `beside`, for the first row of the table. `sizes` in `gallery-viewer.tsx` writes out the same query.
- One grid holds both layouts. On a wide screen the arrows take the middle row, so a caption with a long credit moves the arrows and never runs under one. The photographs' row stays in the grid through a phone's turn and through a zoom: taken out of it, the browser lost the row's place, and a turned phone went back to the first photograph.
- The img's box is all the room there is, and `object-fit: contain` draws the photograph in it, so nothing waits for the file to say its shape. ADR 0071 read each file's shape once it loaded, because a corner rounds the box and not the photograph. With no corner, `lightboxTall` goes.
- A zoom starts from the photograph as drawn: `wholeInside` in `lib/zoom.ts` works out where it stands in the box. While zoomed, the img's box is the photograph's own. It asks the file for no shape then: Chrome gives an img no natural size while the wider file that a zoom asks for is on its way, and Zoom out did nothing until it came.
- The dialog is `100dvh` tall, so none of the page shows under it while a phone's address bar is away.

## Considered options

- A, chosen.
- B: every photograph as wide as the screen, one under the other in one long scroll. On a laptop no photograph is ever whole.
- C: the photograph covers the screen and moves under the pointer, and on a phone the photographs are one ribbon as tall as the screen. It fills a phone, but it shows part of the piece first, and on a laptop with a sharp screen it draws a photograph 2 to 2.6 times larger than its file, where A draws it 1.1 to 1.5 times.
- A with thumbnails: down the left side, under Close, or in the bottom left corner.

The three and the thumbnails are on the branch `prototype/full-screen-gallery`, on the owner's Mac alone.

## Consequences

- This replaces ADR 0069's square, its 92 percent and its name in the top row, ADR 0071 whole, and ADR 0072's square as the zoom's frame, its double click and its "not by dragging". The rest of each stands.
- "Nothing on the photograph" (DESIGN.md) gains its one exception, a zoomed photograph.
- A photograph can only be as sharp as its file. The development store's are about 1,450 px on the long side, so a laptop with a sharp screen draws a 4:3 one 1.5 times larger than its file, where 620 px kept it sharp. The live store makes no copy wider than 1,600 px (ADR 0115), so a larger original changes nothing until that list grows.
- `sizes` names the width of a 4:3 photograph, since the page doesn't know a photograph's shape. A tall one on a laptop fetches a wider file than it needs.
- Opening the lightbox fetched as many bytes in the prototype as before: 191 KB for the bullock cart's three photographs on a laptop with a sharp screen, and 124 KB on a phone. The page's own first load is the speed budget's to hold.
- The cases that change: the lightbox's look and its zoom (`photograph.test.tsx`), the widths it asks for (`gallery-viewer.test.tsx`), and in the browser the laptop's square, the way a zoomed saree pans, and the piece with one photograph (`product.spec.ts`). Two are new there: the photograph's size at four screens, with nothing on it, and the phone that turns.
