---
status: accepted
---

# shadcn's parts come through its CLI, and are rewired by DESIGN.md

The phone menu is the store's first part with behaviour of its own: it opens over the page, keeps the focus inside, closes on Escape and gives the focus back. The owner chose shadcn's Sheet for it on 29 November 2026, over a dialog of our own. `DESIGN.md` says how: "The shadcn primitives (base-nova style, on Base UI) are copied into the storefront and rewired".

From lesson 42:

- `apps/storefront/components.json` is the old store's, unchanged: the base-nova style on Base UI, Tailwind 4 with `src/app/theme.css`, and Lucide.
- A part comes in with `npx shadcn@4.23.0 add <part>`, run from `apps/storefront`, and its first commit holds the file as the CLI wrote it. The next commit rewires it, so the pull request shows each change.
- `shadcn init` isn't run. On a copy it put Google's Geist face into `layout.tsx`, a dark theme into `theme.css`, and its own `--color-primary` and radii over the Haat ones.
- The storefront depends on `@base-ui/react` 1.9.0 and `cn` 0.5.2, pinned. Neither has an install script.
- `cn` merges a part's classes: of two classes in one group, the later wins. Its own tables know only Tailwind's default names, and read `text-h3` as a colour, so `cn("text-h3 text-kajal")` lost the type role. `src/lib/utils.ts` builds `cn` from tables compiled out of `theme.css` by `npm run cn:tables`, as the old store does. `cn-tables.test.ts` fails when the file and the stylesheet differ, and Prettier and ESLint leave the compiled file alone.
- `theme.css` gives shadcn's colour names (`background`, `ring`, `destructive` and the rest) the Haat colour for each job. ESLint stops those names outside `components/ui`.
- The Sheet keeps Base UI's CSS transitions, which the CLI wrote, and takes DESIGN.md's look, sizes and timings. It opens from the left only: the bag drawer and the bottom sheets add their sides when they come.
- The CLI's `button.tsx` is deleted. `button-variants.ts` stays the one table of button classes (ADR 0036), and the Sheet's Close takes its ringed icon look.
- The old `utils.test.ts` comes in with one line moved into a case of its own, skipped for slice 36: `cn("py-section", "py-4")` needs the sections' spacing, which `theme.css` doesn't have yet.

## Considered options

- The CLI's files, rewired, chosen. The behaviour comes from Base UI, which handles the focus, Escape and the scroll lock for every browser, and the look stays the store's.
- A `<dialog>` element of our own. No dependency, but the focus's return, the slide and the scroll lock are ours to get right, and the later drawers and menus would each be written from nothing.
- `cn` with its own tables. One import, but it drops a type role, nothing reports it, and only a reader of the page would notice.
- The Sheet with its classes joined as strings, with no `cn`. Nothing to compile, but every later shadcn part would need its `cn` calls rewritten.

## Consequences

- The drawer's code is about 31 KB compressed: Base UI's Dialog, `cn` and its tables, and the menu. The menu's button fetches it when a shopper reaches for it, so no page loads it at first.
- A token added to `theme.css` needs `npm run cn:tables` in the same commit, or the check fails.
- Base UI's guard sends the focus from past the last row back to the first a moment after the key press. A browser test waits for it.
