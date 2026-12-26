---
status: accepted
---

# The error page is one error state, and its old test waits for its ways

When a page can't read Medusa, the shopper used to get Next.js's own page: "This page couldn't load", with no title, no language, no `main` and no way on. axe found four kinds of fault on it at 375 and 1,024 px on 28 November 2026.

From lesson 36 `apps/storefront/src/app/error.tsx` draws `ErrorState` from `components/feedback/error-state.tsx` inside the header and footer. It says what happened in plain words and that it was nothing the shopper did, then gives "Try again", the page's one haldi button, and "Go to the home page" as the quiet button. DESIGN.md names the error page as one of the few things that are centred. The page answers 500, so a search engine keeps nothing of it.

## The old test

The old `error-state.test.tsx` comes in whole. Two cases run. Four wait for their slices: the phone's "Were you paying?" for the order emails (slice 63), the hours and Help for the business record (slice 26), the frame's marker for the announcement bar and the root error page for the shell (both slice 23).

Three things in the file change, since they pin how the old error state was built:

- The old page took its ways on (the home, Help and the hours) from a React context that the root layout filled. This store has no Help page and no hours yet, so the file renders one `ErrorState`, and the home link is always there. The root error page's case reads that same render until slice 23 brings `global-error.tsx`.
- The old `next/link` stand-in read `href.pathname`, since the old page passed a URL object. Here the link's `href` is a string, so the stand-in is the shell test's plain link.
- The old file replaced `lucide-react`'s icons with plain `svg` elements. This store has no icon library yet, so that stand-in is gone.

## Consequences

- After a server error in a page's first render, Next.js 16.4.6 sends an empty document with the error's digest, and the browser draws the error page once its script runs. Measured on 28 November 2026 with 4x CPU and Lighthouse's phone network: LCP 1,568 ms, CLS 0, 191.5 KB. A browser that runs no script sees an empty page. Lighthouse refuses to measure a page that answers 500, so the speed budget can't hold this page.
- The error state logs the digest to the browser's console, and nothing more. The server's log has the same digest beside the whole error.
- The error page asks "Were you paying?" since ADR 0139, on a phone alone at first, and at every width since ADR 0204.
