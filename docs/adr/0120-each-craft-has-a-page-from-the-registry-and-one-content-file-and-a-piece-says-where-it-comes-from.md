---
status: accepted
---

# Each craft has a page from the registry and one content file, and a piece says where it comes from

Slice 41 in round 3, with Issue 263. The store sells five crafts, and until now no page named one. The old store gives each craft a page, lists them all at `/crafts`, and writes the craft and the district on a card, a bag line and a piece's page. This store brings that, where the owner placed the crafts on 14 December 2026, with the owner's answers of 15 December.

## The crafts

- `packages/shared/src/vocab/crafts.ts` gains each craft's name in Bengali script with its language, and the states its tradition is at home in, each with its district and the page that records it. The file still needs no zod: the types and one unit test check an entry. A craft's other spellings come with the search (slice 42). The old `gi_*` fields stay out, since no craft records a GI fact.
- A craft's summary, its story and its sources are one Markdown file, `apps/storefront/content/crafts/<handle>.md`, copied from the old store. `lib/content.ts` reads a file only for a handle the registry holds, checks its front matter, and keeps it in the cache for hours. `react-markdown` 10.1.0 draws the story on the server, the package the old store uses and the owner approved. It skips HTML, draws no picture, and keeps only `https`, `http`, `mailto` and this site's own links.

## The place a piece comes from

- `product_details` gains `state_code`, `district` and an optional `cluster`, and the publish gate hides a piece without a state or a district. Admin's facts form takes the three under Origin. A saved place is the owner's word and has no source (ADR 0112). A district in the registry keeps its source, because there the store speaks of a tradition, not of a piece.
- The seed gives each piece its record's place, whole or not at all, and fills it in on a store seeded before. Seven old records had no district; the owner named them on 15 December 2026: Jhargram for the woven hat, Paschim Medinipur for the six painted wall pieces. It also gives a ready piece the old store's 1 to 2 dispatch days, the number the delivery promise counts, and each item type its plural, so a listing of one type says "9 diaries".
- A card's first line names the craft and the district, a bag line names them in words, and a piece's page says "Kantha, a craft of Birbhum, West Bengal." under its title, the craft a link. Each is left out where the page already says it. Pattachitra's place reads "Paschim Medinipur, West Bengal"; its second home, Odisha, has no recorded district and stays in the registry.

## The pages

- `/crafts` lists every craft with pieces for sale, and `/crafts/<handle>` opens on the chalk aside, the two names, the summary and the figures, with the story, "About Kantha", beside them from 1,024 px while the craft has no photograph. The words stay in view while the story scrolls. On a phone the story is an open accordion, and the figure "35 pieces for sale" is a link to the pieces. A handle the registry doesn't hold answers as a missing page and reads no file.
- A craft's page lists its pieces as a listing scoped to the craft. The catalogue route takes the scope as `in_craft` and the crafts ticked in Filters as `craft`. A scope isn't a filter: with `in_craft`, the facets hold only what that craft's pieces hold, so the page offers no Craft group and no address can widen it to a second craft.
- The owner chose that a craft's page lists only pieces that can be bought, as the shop does. The old store's page also lists its sold pieces, last and dimmed, and counts them (its ADR-146). So the old `sold` option of the catalogue, the sold card and their cases don't come. A sold piece's own page leads to its craft.
- On a craft's page the count is the section's heading, so on a phone it stands above Filters and Sort, where ADR 0062 puts those first under a page's h1.
- The count route now answers `{ total, label }`, where ADR 0065 had `{ total }`: the label needs an item type's plural, which only the answer holds.

## Where the crafts are found

Crafts of India stands between Jewellery and the gifts in the navigation and is current on every craft's page. The menu lists the crafts under it, and asks for their photographs only once it opens. The home closes with a tile for each craft, the plate leads to its craft's every piece, and the missing page and the empty bag offer the crafts. Every list keeps the catalogue's order, most sold first (ADR 0121), and leaves out a craft with nothing for sale. The home shows each photograph once: its sections choose in order from the ten newest photographs each craft's answer carries.

## Old cases changed

Brought whole, with later slices waiting: the old `vocab/crafts.test.ts`, `lib/crafts.test.ts`, `lib/content.test.ts`, `content-files.test.ts`, `lib/place.test.ts`, the Markdown, sources and figure tests, and `tests/e2e/browse/craft.spec.ts`. Every case that waited for slice 41 runs. These changed:

- A craft's sold pieces, last, dimmed and counted: deleted in the contract's, the resolver's, the catalogue's and the craft page's tests. `revalidate.spec.ts` now sees a sold piece leave its craft's page.
- The registry's zod schema, the GI fact, and the crafts index's figures: deleted with what they tested.
- A place's source and confidence: deleted (ADR 0112). The old case that hid seven seeded pieces for their missing district now sees them shown, and a case of the store's own hides a piece without one.
- "History of Kantha", a phone's name for the story: "About Kantha" at every width, by the owner's choice, so a screen reader hears one name.
- "Keeps the passage to the name and the link when the craft has no content file": replaced by no passage, since that craft has no page to lead to.
- The piece page's first case: four similar pieces at every width (ADR 0073), a saree or a bedspread among them, since a batch's pieces stand in the order they were entered (ADR 0116).
- Admin's journey from draft to published: no search box for the craft (slice 42).

## Considered options

- The story as typed text in code, with no package. The Blog (slice 70) needs Markdown anyway.
- The sold pieces on a craft's page, my recommendation, which the owner declined.
- A piece with no district shown with its craft alone. The owner knew the seven, so the old rule stands.
- `craft` alone for the scope and the filter. A craft's page would then list every other craft's item types at zero.

## Consequences

- After this migration the shop shows nothing until the seed runs again or Admin holds each piece's state and district.
- A sixth craft needs a registry entry and a content file; a test fails when either is missing.
- The speed budget loads `/crafts/kantha` on every run.
