---
status: accepted
---

# A photograph's page takes its LCP from a load with Chrome slowed

ADR 0026 put the speed budget in the check on Lighthouse's simulated phone. From lesson 44, each page whose largest paint is a photograph also loads a second time with the throttling applied, and its LCP comes from that load. This amends ADR 0026. The owner chose on 30 November 2026 to slow Chrome for the photograph's pages.

A row of `tests/lhci/budgets.cjs` with `photo: true` is such a page: the shop and the piece's page now. `tests/lhci/run.sh` runs Lighthouse CI twice into one folder of reports. The first pass loads every page on the estimate, as before. The second loads each photograph's page again, at its own address with `#slowed`, with Chrome itself slowed. Lighthouse CI keeps a requested `#` apart when it groups the reports, so one assertion reads both passes. A photograph's page is held to its LCP line at its `#slowed` load, and to its TBT and byte lines on the estimate.

## Why

The speed budget failed pull request 111 twice and pull request 113 once on the LCP of the shop or the piece's page, and every test passed each time. Over the 18 attempts of the check since lesson 32, the shop's estimated LCP read 2.40 to 2.53 s at every CPU factor from 1.9x to 5.9x. Its failing line is 2.5 s.

The estimate works from one fast load. A request that ended before the largest paint, and a script that began to run before it, count as work that the paint waited for (`getRenderBlockingNodeData` in Lighthouse's Lantern). In a fast load of the store, Next.js's scripts have run before the photograph paints. So the estimate charges the photograph with about 150 KB of script over slow 4G, which Chrome doesn't wait for: the scripts load `async` and at low priority. On the owner's Mac, the piece's page at 2.8x read 2.42 to 2.50 s on the estimate, 1.66 s with the store's scripts blocked, and 1.75 s with Chrome slowed. The old repo found the same, and applied the throttling to every page (its ADR-112).

Measured on the owner's Mac on 30 November 2026 at 4x, the median of 3 runs:

| Page                                           | LCP on the estimate     | LCP with Chrome slowed |
| ---------------------------------------------- | ----------------------- | ---------------------- |
| `/shop`                                        | 2.39 s                  | 1.52 s                 |
| `/products/sky-blue-floral-diary`              | 1.96 s (one run 2.51 s) | 1.86 s                 |
| `/`, `/bag`, `/login`, `/register`, `/account` | 0.62 to 0.78 s          | 1.49 to 1.50 s         |

## Considered options

- A photograph's page also loads with Chrome slowed, and takes its LCP from that load, chosen.
- A photograph's page loads only with Chrome slowed. It saves about a minute, but its TBT would come from the slowed load too. That read 115 and 137 ms against 29 and 48 ms on the estimate, and GitHub's runners have read 3 to 10 times the Mac's TBT on the estimate. A TBT line that passes today could fail. Lesson 44 took the safer reading of the owner's choice.
- Every page loads with Chrome slowed, as in the old repo. About 6 more minutes, past the check's 15 (ADR 0027).
- Keep the estimate, and re-run a check that fails on its LCP alone.

## Consequences

- The check grows by about 3 minutes on GitHub: six slowed runs and a second start of the stack. A slowed run waits at least 5.25 s after the load before it stops (Lighthouse's `nonSimulatedSettingsOverrides`), so it takes about 22 s on the Mac against 10 s on the estimate.
- Each photograph's row that comes back with its slice adds about 1.5 minutes, so ADR 0027's room for about 6 more rows shrinks. The question comes back before the crafts' row (slice 41).
- The estimate still reads the text pages lower than Chrome slowed does. Both readings are under their 2.0 s line.
- `LHCI_THROTTLING=devtools npm run test:lhci` no longer slows every page on the Mac: `run.sh` sets the variable for each pass.
- `lcp-image.mjs` prints a line for each `#slowed` load too, with the same weight as the page's own.
