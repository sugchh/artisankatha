---
status: accepted
---

# A word typed in the header's search leaves the page where it stands

Since ADR 0158 the header's row comes back on the way up, so a shopper searches from far down a page. There, each letter typed in the header's field moved the page behind it up 61 px: "Dhokra" moved All pieces by 366 px. The owner was shown it in Chrome on 24 December 2026 and asked for the fix.

## Why it moved

The root's scroll padding keeps the pinned row's height and 1em free at the top, so a focused control never stops behind the row. The header's own field stands inside that room. At each letter the browser brings the caret into view, took it for hidden, and scrolled the page up by what was missing. The caret stands 24 px from the top and the room is 85 px.

## What a shopper sees

- The page stays where it is while they type in the header's search, and the row stays over it.
- With the text enlarged, the header may scroll away with the page (ADR 0158). A letter typed after that brings the field back whole, as before.

## How it is built

- `theme.css` gives the root 1em of top scroll padding while a field in the header has the focus. The row's height comes back into it as the focus moves on, so a control in the page still stops clear of the row.
- The header's search shows from 1,024 px. Below that an icon stands for it, and nothing changes.

## Considered options

- 1em, chosen.
- No top padding at all. With the text at twice its size, a field that a letter brought back was cut off by 24 px.
- A scroll margin of 0 on every element. Tried: the page still moved.

## Consequences

- ADR 0158 stands, and its line on the root's scroll padding holds for every control but the header's own field.
- The two cases are in `header-scroll.spec.ts`. The older cases filled the field at once, which moves nothing, so they couldn't see it.
- Tested in Chromium. No test here runs in Safari or Firefox.
