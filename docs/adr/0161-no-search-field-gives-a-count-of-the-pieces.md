---
status: accepted
---

# No search field gives a count of the pieces

The owner chose on 22 December 2026 to take the number of pieces out of every search field. ADR 0155 had taken it out of the header's field alone, and kept it on the search page and the "page not found" page.

- The header's field and the "page not found" page's say "Search pieces, crafts or districts".
- The search page's field says "Search pieces". On a phone it shares its row with Cancel, and the longer words don't fit there.
- Each is the field's own placeholder. Words that outgrow a field, as with the text enlarged, end in "…".
- Every count outside a field stays: "7 pieces for basket" over the results, the crafts' counts and the rest.
- The code that only served the count is gone: `CountedSearchField`, `CountedHint`, `searchHint` and `readPieceCount`.

## Old cases that change

`CONSTRAINTS.md` says nobody deletes a failing test. These pin the number, and the owner's decision above is the reason they change:

- `components/layout/search-form.test.tsx`: the three cases of the count go: its number, its absence when the stall can't be read, and its text over the empty field. The header's cases expect the words with no number.
- `app/not-found.test.tsx`: the field's case also reads its words.
- `lib/data/pieces.test.ts`: `readPieceCount`'s case goes, and so does its row in the two cases of a part read from the stall.
- `app/search/page.test.tsx`: the two lines on the placeholder expect "Search pieces".
- `browse/search.spec.ts`, "a word typed before the stall's count comes stays in the header's field": it reads the "page not found" page's field, and waits for the whole page, whose newest pieces still stream in after it.
- `browse/shell.spec.ts`: the two lines on a placeholder expect no number. Only cases that wait for slice 70 reach them.

## Considered options

- The number out of the header's field alone, as ADR 0155 has it. Rejected by the owner, who wants no count in any search field.
- The longer words in the search page's field too. On a phone they would end in "…" at the normal text size.

## Consequences

- This replaces ADR 0155's line that keeps the count in the two other fields, its line that keeps `CountedSearchField`, and what it says of the old cases that read the count. It replaces ADR 0123's line on the count in a field's hint. The rest of both stands.
- The "page not found" page, which every page's answer carries, no longer reads the count. It still reads its newest pieces, from the same cached answer.
- No package is added.
