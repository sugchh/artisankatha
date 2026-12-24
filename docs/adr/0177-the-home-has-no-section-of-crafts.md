---
status: accepted
---

# The home has no section of crafts

The home drew "Crafts of India" under "Just in at the stall": a tile for each craft with pieces for sale, once there were two. On 24 December 2026 the owner asked for it to be smaller, saw six designs, three of them inside the real home page, and then decided: "remove the crafts of india section all together what i feel from the homepage".

## What a shopper sees

- The home is Shop by type, the plate, "Just in at the stall", then "How the stall works".
- The crafts are where they were everywhere else: Crafts of India at `/crafts`, each craft's own page, and the links in the header, the menu and the footer. The plate still links to its batch's craft while that craft has more pieces than the batch.
- A search that finds nothing still ends on the crafts, as tiles from 768 px and as pills on a phone.

## How it is built

- `CraftTilesSection` goes, and `CraftTiles` stays for the search page. It draws each craft's first photograph, and no longer takes one that a page chose.
- `chooseHomePhotos` chooses for the plate, "Just in" and Shop by type, in that order. The look through the stall's first page for a craft's tile (ADR 0169) goes with the tile.
- `readHome` still reads the crafts for the plate: its words, its craft's link and its thread. It reads the same two answers as before.
- The catalogue still sends ten photographs with each craft and item type. For a type that is as many as the plate and "Just in" can show between them, and a type whose ten are all shown repeats its newest. A craft needs only its first now. Its ten stay, since the two apps would have to change together.

## Considered options

- No section, chosen.
- A smaller section, in six designs. None is used, and none is kept in the store.

## Consequences

- This replaces what ADR 0169 says of the craft tiles' photographs. The rest of it stands.
- A shopper who scrolls the home to its end no longer meets the crafts there. The header's link leads to them, and the menu's on a phone.
- Shop by type chooses straight after "Just in", so a type's tile can show a photograph that a craft's tile would have taken.
- "From the blog" follows "Just in at the stall" when the Blog comes.
- The tiles show only from 768 px on the search page, so their two across and three from 640 px now have no page. They stay as drawn, for a page that shows them on a phone again.
- The browser cases of the tiles' widths, their words and their keyboard stops move to the search page, and the home's at 639, 640 and 767 px go with the section. The home's case that no photograph shows twice stays, without the tiles.
- The unit cases change with the code. In `home.test.ts` and `data/home.test.ts` the crafts' photographs go, and what they held of an only photograph and of an empty well is held for a type. In `sections.test.tsx` the tiles are drawn as the search page draws them, and the case of a home with one craft goes.
