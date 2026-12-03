---
status: accepted
---

# A photograph is a plain img that `getImageProps` describes, and no module imports next/image's component

Since lesson 54 `/shop` counted 153.7 KB of script in its 155 KB row, 6.5 KB more than any other page (Issue 139, item 6). The build's own lists of client modules show why:

- `<Image>` of `next/image` is a client module: its code goes to the browser.
- The bundler writes one group of client chunks for each server entry of a route. What the root layout's group holds, every page has. What a page holds beyond that goes into a chunk of the page's own. Next.js's docs don't describe this: it is read from the build's `page_client-reference-manifest.js` files, and the old store's ADR-114 found the same.
- The home page and a piece's page held `<Image>` and nothing else of their own, so they shared one chunk, 5.5 KB gzipped. The shop and a kind of piece's page held `<Image>` and Sort's island, so their chunk held both, 6.2 KB.
- A page's first load prefetches the pages its header links to, and the home page's answer names the home page's chunk. So every page fetched the first chunk, and the shop fetched `<Image>`'s code a second time in its own.

From lesson 56:

- `components/piece/photograph.tsx` holds `Photograph`, the one part that draws a piece's photograph. It asks `getImageProps` of `next/image` for the attributes `<Image>` would write on its `img`: the photograph's address at each width through the optimiser, `width`, `height`, `sizes`, `loading`, `fetchPriority` and `decoding`. It writes them on a plain `img`. `getImageProps` runs on the server, so a photograph hands the browser no script.
- A card and a piece's page draw their photograph through it. Each says the width, the `sizes` and when the browser fetches it (`high`, `eager` or `lazy`), as before.
- `src/client-islands.test.ts`, the old store's test, comes with it. A case of the store's own fails for any module that imports or re-exports anything of `next/image` but `getImageProps`, and names the module.
- The optimiser, its settings in `next.config.ts` and the photographs' addresses stay as they are.

## What a shopper loses

Nothing today. In the browser `<Image>`'s code does five things: it removes a blur placeholder once the photograph has loaded, calls `onLoad` and `onError`, shows the `alt` text when a photograph fails to load, preloads an image that has `preload` set, and warns in development. The store uses none of these: no photograph has a placeholder or a handler, every `alt` is empty, and no photograph sets `preload`. Next.js's page on the component says `getImageProps` "cannot be used with the `placeholder` prop because the placeholder will never be removed".

The preload of a photograph that doesn't wait is React's work. React's page on `<img>` says that during server rendering React "automatically generates a preload hint" for an `img`, unless it is lazy. A unit test holds that.

## Measured

On the rehearsal's builds of `main` and of this branch, gzipped:

| What a page adds to the layout's 8.4 KB | `main`                           | The branch            |
| --------------------------------------- | -------------------------------- | --------------------- |
| `/` and a piece's page                  | 5.5 KB: `<Image>`                | nothing               |
| `/shop` and a kind of piece's page      | 6.2 KB: `<Image>`, Sort's island | 0.9 KB: Sort's island |
| `/checkout`                             | 2.1 KB: the checkout's form      | 2.1 KB: the same      |

On the Mac, 3 December 2026. The script is Lighthouse's count in the speed budget. The document is the server's whole answer, gzipped in one piece, and unpacked:

| Page           | Script as sent    | The document gzipped | The document unpacked |
| -------------- | ----------------- | -------------------- | --------------------- |
| `/shop`        | 153.7 to 142.6 KB | 20.6 to 22.5 KB      | 161.4 to 205.2 KB     |
| `/`            | 147.2 to 141.3 KB | 10.7 to 14.2 KB      | 89.9 to 105.4 KB      |
| A piece's page | 147.2 to 141.3 KB | 8.7 to 9.2 KB        | 64.1 to 66.7 KB       |

The document grows because a page's HTML holds a second copy of the page for React, and that copy now holds each `img` with its ten addresses, where it held `<Image>`'s short list of properties. It also holds a preload hint, with the ten addresses again, for each photograph that doesn't wait. The addresses repeat, so compression takes most of it back. In all the shop sends about 9 KB less, a piece's page 5 KB less and the home page 2 KB less. The bag's and Sign in's HTML is the same as before. On the wire a document weighs 2 to 5 KB more than its gzipped whole, and that part changes from load to load with how the server cuts the stream.

On the same two builds the server's HTML holds the same 49 `img` tags and 13 preload links on five pages, in the same order, with the same attributes and values. Two things differ: `data-nimg="1"`, a mark that only `<Image>` writes and nothing in the store reads, is gone, and the classes stand in another order.

## The old tests

- `src/client-islands.test.ts`: the first rule (an island reaches neither the class-merging engine nor Base UI) runs for the store's two islands, as the old store wrote it. Two cases wait: the filters' island for slice 4, and the Blog's share list for slice 70.
- Its second rule changes, because it pins the old store's fix. The old store keeps `<Image>` and has every page hold it (its ADR-114), so its test counts `next/image` among the not-found page's client references. Here no page holds it. `next/image` leaves that list, and the new case takes its place.
- The not-found page's rule stays for `next/link`, `next/form` and lucide's icons. A piece's page waits for slice 38: it draws no link of its own until its trail comes.
- `CONSTRAINTS.md` counts 114 cases that wait, where it counted 111.

## Considered options

- `getImageProps`, chosen by the owner on 3 December 2026.
- Keep `<Image>` and import it in the root layout, so its code sits in the layout's group once. Measured on a build: the layout's script grows by 5.4 KB, `/shop` falls to about 148 KB, and the bag, the checkout and the account pages keep paying for a component they don't draw. The layout would import a module only for the bundler's sake.
- Keep `<Image>` and have every page hold it, as the old store does. Every page of the old store draws a photograph. Here the bag, the checkout and the account pages draw none.
- A plain `img` with addresses written by hand. That copies the optimiser's address format and its list of widths into the store's code, where the next Next.js release can leave it behind.

## Consequences

- Every page's first load is 5.9 KB of script lighter, and the shop's 11.1 KB. The script rows of the speed budget stay where they are; whether to lower them is an Issue.
- The shop's document is 43.8 KB larger unpacked and 1.8 KB larger gzipped, and the home page's 15.5 KB and 3.5 KB. A shorter list of widths, as the old store's `IMAGE_WIDTHS`, would shrink both copies; that is an Issue.
- That a module which imports only `getImageProps` sends no script rests on the bundler: `next/image`'s entry also re-exports `<Image>`, and Turbopack drops what isn't used. Next.js's docs don't promise it. The build's lists show it today, and the speed budget's script rows would show a change.
- A photograph that needs a blur placeholder, or a fallback when it fails to load, needs a script of the store's own or `<Image>` back in one module, with a new ADR. A written `alt` needs a look first: the `img` carries `color: transparent`, which hides the `alt` text of a photograph that fails.
- The `img` needs two things that `<Image>` took care of: an `alt` written out beside the spread attributes, since the lint rule can't see inside them, and one `eslint-disable` line for `@next/next/no-img-element`, which asks for `<Image>`.
- The test reads `import` and `export` lines. A dynamic `import()` or a deep path into Next.js's folders would pass it. The speed budget is the second line there.
