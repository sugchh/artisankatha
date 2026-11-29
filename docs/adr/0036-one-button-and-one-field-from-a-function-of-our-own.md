---
status: accepted
---

# One button and one field, from a function of our own

Before lesson 39, seven files wrote their own button classes and three wrote their own field classes. The strings had drifted: the account's Sign out had a kajal edge where `DESIGN.md` gives it sutli, and a disabled Pay faded to 60 percent where `DESIGN.md` says "Never opacity". Lesson 39 brings the old repo's `control-edges.test.tsx`, which holds the button's and the field's classes to `DESIGN.md`.

From lesson 39:

- `components/ui/button-variants.ts` holds the one button. `buttonVariants({ variant, size })` returns its classes: five looks (primary, neem, outline, ringed, link) and three sizes (default, large, icon). `rowButton()` is the large button across its row. The quantity stepper's two strings move there too.
- `components/ui/input-styles.ts` holds the one field: `inputStyles`, `selectStyles` and `labelStyles`. A focused field draws its focus line over its edge, with the new `focus-field` utility in `theme.css`.
- A page takes its button's and its field's classes from these two files, and adds only its place: a margin, a width.
- `buttonVariants` is a plain function and two tables, not the old repo's `class-variance-authority`. The test calls it the way the old repo's test called the `cva` function, so the old cases pass unchanged.
- The theme gets the motion of a hover and a press: 120 ms, easing out, as `DESIGN.md` gives them.
- Four things a shopper sees change, each as `DESIGN.md` gives it: a focused field draws its focus line on its edge, a disabled button is khadi inside a sutli edge where it faded, Sign out has a sutli edge, and a button's colours change over 120 ms. The owner chose them on 29 November 2026.
- Five old cases wait for their slices: the checkbox and the radio for slice 57, the Previous link, the filter pill and the page number for slice 37, the option that can't be chosen for slice 38, and the order's timeline for slice 56. Each imports its component inside the case, so the file loads before those components exist.

## Considered options

- A function of our own, chosen. The function and its two tables are 40 lines that anyone can read, and they add nothing to `package.json`.
- `class-variance-authority`, as the old repo has it. It is one more dependency for a job that two tables and an `if` do, and `cva` would run in the browser for the checkout's island too.
- A `<Button>` component. A link drawn as a button has to stay an `<a>`, and a button in a form posts with no script. A string fits both, and a component would have to wrap each.
- Leave each page its own strings. Then the next page copies one, and nothing notices when the copies differ.

## Consequences

- A new look or size is a row in a table, a key in a type and a case in the test, in one pull request.
- No two classes from one call set the same property, so the string needs no merge step. A caller that adds a class which sets a property the button already sets, such as `px-4`, gets both, and Tailwind's order decides between them. Add only classes the button doesn't set.
- `buttonVariants` comes to the browser with the checkout's island and the error page, which every page loads: 0.4 KB more script on each page, compressed. It imports nothing, so nothing else comes with it. Keep it that way.
- The `select` keeps the browser's own arrow. The old field's `appearance-none` and room for a chevron wait for the icons (slice 23).
