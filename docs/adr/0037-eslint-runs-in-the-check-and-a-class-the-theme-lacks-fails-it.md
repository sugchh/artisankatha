---
status: accepted
---

# ESLint runs in the check, and a class the theme lacks fails it

`theme.css` clears Tailwind's own colours, text sizes and corners, so `bg-red-500` or `text-sm` makes no CSS, and nothing warns: the element just has no style (Issue 19). `DESIGN.md` says the same of `shadow-md` and `ease-in-out`: "They are removed from the theme, and the lint rejects them." Before lesson 40 the repo had no lint, and the theme still kept Tailwind's weights, tracking, leading, shadows, blurs, perspectives, aspect ratios and containers.

From lesson 40:

- The storefront runs ESLint 9.39.5 with `eslint-config-next` 16.4.6: Next's Core Web Vitals and TypeScript rules, as Next's docs set them up. `npm run lint -w @artisankatha/storefront` runs it, a warning fails it too, and `npm run check` runs it as Turborepo's `lint` task.
- The old repo's `no-restricted-syntax` patterns come in `eslint.config.mjs`. A class from Tailwind's default set, a token of the old Resist design, a colour literal, `rounded-full`, a `dark:` class or a jute control is an error, and the message names the class to use and the section of `DESIGN.md` that says so.
- A shadcn alias name such as `bg-primary` is allowed only in `components/ui`, and `dangerouslySetInnerHTML` only in the JSON-LD builder that slice 44 writes, at `src/lib/seo/json-ld.tsx`.
- `theme.css` clears the rest of Tailwind's defaults that `DESIGN.md` removes, and gets the tokens that the lint's messages name: three containers (drawer, menu, dialog), the sticker's shadow, `tracking-digits`, three aspect ratios and `ease-in`. Tailwind writes a token into the stylesheet only when a class uses it, so a token without a user costs no bytes. The utilities `focus-inset` and `first-line-icon` still come with their slices, 23 and 49.
- Tailwind reads class names from `src` only, and not from the tests (`source("../")` and `@source not` in `theme.css`). Before this, it also made CSS for the classes that a test or a config file named.
- The old repo's `lint-rules.test.ts` holds the rules to the theme: each rejected class compiles to nothing or is banned by decision, and each class a message names compiles. Its link and route rules wait for slice 29, its social card rule for slice 44, and four of its classes for slices 23 and 49.
- The owner chose ESLint in the check on 29 November 2026.

## Considered options

- ESLint with the old repo's patterns, chosen. Each pattern names the class to use instead, and the old test compiles the classes that the messages name.
- ESLint 10.15.0. Next's docs say `eslint-config-next` works with it, but `eslint-plugin-react`, `eslint-plugin-import` and `eslint-plugin-jsx-a11y` list only ESLint 9 among their peers, so npm installs a second ESLint, 9.39.5, beside 10 for them, and an `overrides` entry in `package.json` doesn't change that. One copy is easier to reason about. ESLint 9 reached its end of life on 6 August 2026, and npm marks 9.39.5 deprecated. It reads only this repo's code, on the owner's Mac and on GitHub, and none of it reaches a shopper, so the move to 10 comes when those three plugins list it. Dependabot already leaves a major version to the owner.
- `eslint-plugin-better-tailwindcss` and its `no-unknown-classes` rule, which reads the theme and flags every class it doesn't know. It catches more than a list of patterns, but it can't name the class to use instead, and it is one more dependency.
- The old test alone, with no lint in the check. The test proves the rules on sample strings, and only a lint run checks the pages' own classes.

## Consequences

- A new pattern is a row in `bannedStyling` and a row in the test, in one pull request. A new token is a line in `theme.css` and its value in `DESIGN.md`.
- The lint runs in the check, at each push through the pre-push hook, and in the editor as you type.
- A class written only in a test makes no CSS. A page's class must be in a file under `src` that isn't a test.
- A pattern catches a class only in one string. Classes joined from several strings, as in `buttonVariants`, are held by `control-edges.test.tsx` instead.
- The backend and the shared package have no lint yet. The old repo lints both; they come with a later lesson.
