---
status: accepted
---

# Lucide draws the store's icons

`DESIGN.md` names the icon set: "Lucide outline icons with round caps", 24 px at a stroke of 1.75 in the header. Lesson 41 needs the first three, the bag, the person and a tick, and lesson 42's menu needs three more.

From lesson 41:

- The storefront depends on `lucide-react` 1.77.0, pinned like every other dependency. It has no install script.
- Each icon is drawn as an inline SVG in the page's HTML. Lucide's icon component is a client component (`"use client"`, for its context of defaults), so the browser also loads the component and the drawing of each icon the page shows: 1,064 bytes compressed for the header's three, measured on the home page.
- `theme.css` draws a 24 px icon's line at 1.75, so a page passes the size alone.
- `lucide-react` sits in the root's `node_modules`, beside Medusa's React 18. On Node its entry is a CommonJS file that would load that React, so `vitest.config.ts` has Vitest read its ES module build and gives every import of React the storefront's own copy.

## Considered options

- `lucide-react`, chosen. `DESIGN.md` names Lucide, the old store uses it, and shadcn's parts expect it.
- SVG components of our own, copied from Lucide. No dependency and no script for the browser, but each icon is a file to keep up to date by hand, and shadcn's parts would still import `lucide-react`.
- An icon font. One file for every page, and an icon that a font fails to load turns into a letter.

## Consequences

- A new icon is one import. Its name comes from lucide.dev. Each one the first screen shows adds its drawing to the page's script.
- npm releases `lucide-react` almost every day, so Dependabot proposes it often. Its version stays pinned, and an update is a pull request like any other.
- The owner chose `lucide-react` on 29 November 2026.
