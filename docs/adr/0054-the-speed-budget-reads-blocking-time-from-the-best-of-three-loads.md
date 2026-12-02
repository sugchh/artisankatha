---
status: accepted
---

# The speed budget reads blocking time from the best of three loads

The speed budget loads each page three times, and held each timing to the median of the three (ADR 0026). Pull request 129 failed twice on one line, the Total Blocking Time of the piece's page: 284, 295 and 139 ms on a runner at 3.5x, then 268, 112 and 280 ms on a runner at 4x. The line fails past 250 ms. Lesson 50 changed no code that the browser runs on that page, and on the laptop the page read 80, 32 and 32 ms at 4x.

The same line failed once before, on pull request 113, at 258, 264 and 198 ms (Issue 118, item 3). Other pages show the same two bands: the home page read 560, 226 and 119 ms on pull request 123, and the shop 252, 211 and 84 ms on pull request 125. A load lands near 100 ms or far above it, and nothing in the page decides which.

The likely cause is the runner. Chrome shares its two CPUs with Next.js, Medusa and Postgres. When one of them works in the middle of a load, a task on the page takes longer on the clock, and Lighthouse counts the extra as blocking time. This isn't proven: a passing run prints no numbers, so the evidence is the runs that warned or failed.

From this pull request:

- `tests/lhci/lighthouserc.cjs` reads Total Blocking Time from the best of a page's three loads, Lighthouse CI's `optimistic` method. Its lines stay where they were: a warning past the row, 200 ms for most pages, and a failure past the row and a quarter.
- LCP, the layout shift, the fonts and the bytes stay on the median of three.
- `tests/lhci/budget.test.mjs` says both, and that the piece's page still warns past 200 ms and fails past 250 ms.

The owner chose this on 2 December 2026.

## Considered options

- The best of three loads, chosen. A busy neighbour only ever adds time to a task, so the lowest load is the nearest to the page's own cost. A change that makes a page block longer raises all three loads, and still fails: with loads of 284, 295 and 260 ms the line fails at 260.
- Run the check again until it passes. Each try costs 16 minutes, and a check that is red by chance teaches nobody to read it.
- A higher line for the piece's page. It would let a real 50 ms through on every runner.
- Five loads and their median. The speed step would take about five minutes more, past the check's 20 (ADR 0049).
- Blocking time from the load with Chrome slowed. ADR 0044 measured it: that load reads higher for reasons of its own.

## Consequences

- One quiet load of three passes the line. A page that blocks longer on two loads of three, and not on the third, passes too.
- The rows' numbers are the same, so `CONSTRAINTS.md` doesn't change. How a row picks its load changed.
- Issue 118 keeps two open items that would settle the cause: every load's numbers in the log, and the host's score during each load.
