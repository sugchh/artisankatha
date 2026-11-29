---
status: accepted
---

# The menu holds only links to pages the store builds

The old store's navigation has eight links: New in, Textiles, Home and living, Art, Jewellery, Crafts of India, the Blog while a post is published, and Gifts under ₹1,000. Its menu adds Help's four links and the crafts with their counts. Of all of these, this store builds one page today: the shop, which New in leads to. The kinds of piece and Gifts are pages of the shop's filters (slice 37), and the crafts, Help, the policies and the Blog come in round 3.

From lesson 42:

- `components/layout/navigation.ts` holds the menu's rows. Today that is New in alone.
- A row joins the list in the pull request that builds its page. `menu-links.test.ts` fails when a row leads to a path with no `page.tsx` in `src/app`.
- The header's navigation row from 1,024 px waits for the kinds of piece. A laptop's header keeps the lockup, the account and the bag, as before.
- The old `navigation.test.ts` waits too. Every case of it reads links this store doesn't have yet: the footer's columns, the Blog and the kinds.

## Considered options

- Only the links whose pages exist, chosen. A shopper never meets the not-found page from the menu.
- Every link of the old store now. The menu would look finished, and seven of its eight rows would lead to the not-found page.
- The menu later, with the kinds of piece. A phone's header would keep no way to the shop until then.

## Consequences

- The menu grows by one line of `navigation.ts` with each page, and its test checks each one.
- The navigation row, the menu's crafts and Help sections and the old `navigation.test.ts` each name the slice that brings them in the Issue this lesson opens.
