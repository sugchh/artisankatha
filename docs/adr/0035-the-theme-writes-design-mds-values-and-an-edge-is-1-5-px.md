---
status: accepted
---

# The theme writes DESIGN.md's values, and an edge is 1.5 px

Lesson 38 brings three files from the old repo: `DESIGN.md`, the Haat design, which gives every token's value in its front matter, and the old `theme.test.ts` and `fonts.test.ts`. The old theme test's first case compared `theme.css` with section 6.1 of the old repo's `docs/rebuild/05`, character for character. That document isn't in this repo. So the case now compares `theme.css` with `DESIGN.md`'s front matter: each of the 13 colours, each of the 6 corners, and the size and line height of each of the 10 type roles. The other cases are the old repo's, and four of them compile `theme.css` with `@tailwindcss/node`, the compiler that `@tailwindcss/postcss` runs in the build.

From lesson 38:

- `DESIGN.md` is the source of the design's values. A value changes there first, and in `theme.css` in the same pull request.
- An edge is 1.5 px, as `DESIGN.md` says. `--default-border-width: 1.5px` sets `border`, `border-t`, `divide-y` and the others that take no number. A rule that separates rows stays 1 px, written `border-t-1`, `border-b-1` or `divide-y-1`. The owner chose this on 29 November 2026.
- The colours sit in `@theme static`, so Tailwind writes all 13 on `:root` whether a class uses one or not, with `--color-primary` for the one action. Razorpay's window reads `--color-primary`.
- `fonts.ts` loads Kalam, the chalk aside's face, with `preload: false`, and the theme has `--font-hand` and `text-chalk`. No page uses them yet, so no browser downloads the file.
- The storefront names `@tailwindcss/node` 4.3.5 as a development dependency. The owner chose this on 29 November 2026.
- Two old cases wait for their slices: the icon beside text for slice 49, and the root's scroll padding and the bars for slice 23.

## Considered options

- Compare `theme.css` with `DESIGN.md`'s front matter, chosen. It keeps the old case's aim, a stylesheet that says what the design says, with the source this repo has.
- Leave the first case out. Then a colour could change in one file and not the other, and nothing would fail.
- Bring section 6.1 of the old `docs/rebuild/05`. That would be a second copy of the design to keep in step with the first.
- Keep 1 px edges, as round 1 had them. The old border case would need a change of its own, and every control would draw a thinner edge than the design gives.
- Write `border-[1.5px]` on each control. Each new control would have to remember it, where one theme value sets them all.
- Compile with PostCSS and `@tailwindcss/postcss` in the test. The plugin looks for classes in the repo's files, so a case couldn't name the classes it checks, and PostCSS isn't named in `package.json` either.

## Consequences

- ADR 0004 changes in two places. Its contrast test is now `colours.test.ts`, with two more pairs for sutli, the edge of a control. And Kalam is loaded now, before the first chalk aside.
- A change to `DESIGN.md` alone runs the storefront's tests again, since `turbo.json` names it among their inputs.
- The case reads the front matter with two regular expressions, not a YAML parser. Front matter written another way, such as `{ haldi: "#F2B035" }` on one line, fails the case, and the case then needs a parser.
- Prettier writes a hex colour in small letters in `theme.css`, and `DESIGN.md` writes capitals. The new case compares them in capitals, and the old case that finds haldi's `#F2B035` on `:root` now ignores the letters' case.
