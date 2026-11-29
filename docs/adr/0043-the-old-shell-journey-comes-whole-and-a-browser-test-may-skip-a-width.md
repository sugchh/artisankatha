---
status: accepted
---

# The old shell journey comes whole, and a browser test may skip a width

The old store's `tests/e2e/browse/shell.spec.ts` is its browser journey for the shell: the header, the menu, the footer, the pinned row and the pages with enlarged text. It is 1,002 lines and 23 tests. Most of them read parts this store doesn't have yet, such as the search field, Help, the footer's columns, the crafts and the Blog. Lessons 41 and 42 copied two of its cases into `pages.spec.ts`.

From lesson 43, the file comes whole, as ADR 0011 asks:

- 6 tests run: the slide and the fade of the menu, the lockup at three widths, the signed-in header and menu, the skip link, and lesson 42's menu case, which moves here from `pages.spec.ts` with the skip link's copy.
- 18 tests wait, each named for the slice whose lesson can take its skip off: 8 for the Blog (slice 70), the last of the parts they read; 5 for the pinned row (slice 23, with the announcement and hold bars of round 3); 2 for the crafts (slice 41); 2 for Help and its pages (slice 46); 1 for search (slice 42). A loop that writes one test per page counts once.
- `tests/e2e/checks.ts` moves to `tests/e2e/browse/checks.ts` with `git mv`, then the old store's 512-line file of the same name replaces it. Its first 25 lines were this store's file already.
- `tests/e2e/ci-shopper.ts` is this store's own. The old one signs in as one customer that its CI stack makes at the start. This stack's database is new at each run, so `signInCiShopper` registers a new shopper named Test through the same three Store API calls as Create account.
- The stack's addresses move from `playwright.config.ts` to `tests/e2e/stack/addresses.ts`, so the config and `ci-shopper.ts` read one copy.
- `tests/e2e/tsconfig.json` adds `DOM.Iterable` to `lib`, so a `for … of` over a `NodeList` type-checks, as the old checks' helpers need.

One old helper changes, because it pins how the old drawer moved, not what the menu does. `menuAtItsFirstFrame` read the drawer's `transform` at its first frame. This store's drawer moves with the CSS `translate` property, through Base UI's CSS transitions (ADR 0040), so `transform` reads `none` and the slide case failed. The helper reads `translate`, and `AT_REST` matches `none` or `0px`.

`scripts/check-skips.mjs` learns one more form, and this amends ADR 0011. Inside a browser test, `test.skip(isMobile, "why")` or `test.skip(!isMobile, "why")` skips the run at one width. The old lockup case sets 390, 768 and 1,440 px itself in the laptop's run, so the phone's run would only repeat it. Such a case runs at the other width, so nothing waits and nothing is counted. Any other condition, such as `test.skip(true, …)`, still fails the check. The owner chose this on 29 November 2026.

## Considered options

- Bring the file whole and let the rule read a skip by width, chosen. The old cases stay as written, and a search for `slice 70:` finds the cases the Blog's lesson must run.
- Rewrite the nine width skips so that each case sets its own width. Every one of them would differ from the old file, for no change in what the journey checks.
- Copy only the cases that run now. The rest would need copying again later, by hand, from a file that may have changed.
- Make one test customer in `seed-demo.ts`, as the old CI stack does. The backend's seed would hold a password for the tests alone.

## Consequences

- 90 cases wait for a slice: 23 more, 5 in `current-nav.test.ts` and 18 here.
- The shell journey's 11 runs at the two widths take about 6 seconds on this Mac, 7 runs more than `pages.spec.ts` held. Each signed-in case registers one shopper in the tests' database.
- The rule still reads text. A width skip written another way, such as `test.skip(({ isMobile }) => isMobile)`, fails the check until the rule learns it.
- The rule checks a skip's form, not that its test runs somewhere: a test that holds both width forms would never run. The Issue of lesson 43 says how to catch that.
