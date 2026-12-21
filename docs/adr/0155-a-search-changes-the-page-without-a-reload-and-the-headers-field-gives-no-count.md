---
status: accepted
---

# A search changes the page without a reload, and the header's field gives no count

Browsing the store changes the page without loading it again: the links do, and so do Sort and the filters (ADRs 0058, 0064 and 0066). A search still loads the whole page afresh, because ADR 0123 made each search field a plain GET form so that a search works with no script. The owner noticed it on 21 December 2026, had the cost in script measured, and chose the change. The same day the owner took the number out of the header's field. Issue 338 holds the spec, with ADR 0154's skeletons.

## The forms

- The three search forms become Next.js's `<Form>` (`next/form`): the header's, the search page's and the "page not found" page's. Once the store's scripts run, a search asks the router for the results' address and the page stays. Until then, and without them, it is the same plain GET form to `/search`. It comes with Next.js, so it is no new dependency.
- The header's field empties once the results show, as it does today, when the reload empties it. The search page's own field holds the term, as today.
- The results open at the top of the page, as today.
- After a search from the header the keyboard's focus goes to the top of the page, as the reload sends it today, so the next Tab reaches the skip link.

## The header's words

- The header's field says "Search pieces, crafts or districts", with no number.
- Every other count stays: "Search 73 pieces" on the search page, "Search 73 pieces, crafts or districts" on the "page not found" page, "7 pieces for basket" over the results, and the rest.
- The words no longer change after the page draws, so the header's hint can be the field's placeholder again. ADR 0123 took it out of the placeholder because the count streamed in and drew the field again. `CountedSearchField` stays for the "page not found" page, for that reason.

## Measured

On the owner's Mac on 21 December 2026, on Next.js 16.5.0, in a build made only to measure:

- `<Form>` adds 0.9 KB of script to each of the eight pages measured, since the header is on every page. A piece's page goes from 157.8 to 158.7 KB of its row's 160. The code that empties the header's field and moves the focus isn't in that number, so the pull request measures again. Over the row, the work stops and the owner decides.
- With no network delay, the results took 46 ms where the reload took 83 ms.
- The header's field kept its word and the focus, and the results opened 48 px down the page. None of the three is what this record asks for, so each needs code of its own.

ADR 0057 turned `<Form>` down for a listing: it brought 6.9 KB, of which 1.1 KB was `<Form>` and the rest a second copy of `next/image`'s code. No module has imported that code since ADR 0060. A listing's own form stays as ADR 0057 has it.

## Old cases that change

`CONSTRAINTS.md` says nobody deletes a failing test. These pin the number in the header's field, and the owner's decision above is the reason they change:

- `components/layout/search-form.test.tsx`: the header's cases expect the words with no number. The cases of the count, and of its text over the empty field, read the "page not found" page's field, which keeps both.
- `browse/search.spec.ts`, "a word typed before the stall's count comes stays in the header's field": it reads the "page not found" page's field, where a count still streams in.
- `browse/shell.spec.ts`: the line of `expectShell` that reads the header's placeholder expects no number. Only cases that wait for slice 70 call it.

## Considered options

- `<Form>` on all three forms, chosen by the owner.
- Plain forms, as ADR 0123 has them. Rejected: search was the one part of browsing that loaded the page again.
- The number out of all three fields, as first proposed. The owner kept it everywhere but in the header.
- The focus left in the emptied field, ready for another search, as `<Form>` leaves it. The owner chose the top of the page.
- The word left in the header's field after a search. Rejected: with no reload it would stay there as the shopper goes round the store.

## Consequences

- This replaces two parts of ADR 0123: that each form is only a plain GET form, and that the header's hint counts the stall. The rest stands.
- The search page keeps blocking (ADR 0154), and the browser's own sign that a page is loading goes with the reload. On a slow connection nothing on the page changes between Enter and the results, as after a press on any link to a page that blocks.
- From 1,024 px the header's form fetches the search page's static shell ahead of time, as the phone's search icon does today.
