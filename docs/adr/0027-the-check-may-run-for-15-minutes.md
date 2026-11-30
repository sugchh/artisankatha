---
status: superseded by ADR 0049
---

# The check may run for 15 minutes

ADR 0024 gave the one check 10 minutes, the owner's choice on 27 November 2026. Pull request 89 added the speed budget, and its check took 9 minutes 7 seconds (run 46111247804): install 46 s, `npm run check` 34 s, Postgres 13 s, the backend's tests 91 s, the browsers 21 s, the browser tests 72 s and the speed budget 258 s.

Each row of the budget that comes back with its slice adds about 32 seconds on GitHub: three runs of one page. The 22 rows need about 12 minutes of Lighthouse alone. So 10 minutes in one job can't hold the whole budget.

The owner chose on 28 November 2026 to raise the limit to 15 minutes. `timeout-minutes: 15` in `ci.yml` says so, and `CONSTRAINTS.md` names the limit.

## Considered options

- 15 minutes in the one job, chosen. The brief keeps the check one job, inside GitHub's free tier.
- A second job for the speed budget. It would start after the first, about 6 minutes later, and set up Node, the install and the stack a second time. The brief rules out a second job.
- Fewer runs a page. One run is about three times faster, but it has no median: a cold first run would fail a row.

## Consequences

- The limit leaves room for about 6 more rows: the slices 41, 42, 46, 50 and 53 bring them. The question comes back in round 3, before the next row would pass the limit.
- GitHub Free gives the repo 12 dollars of Actions a month, about 2,000 minutes on the 2-core Linux runner. At about 10 minutes a run, that is about 200 runs a month.
- A check that hangs is stopped 5 minutes later than before.
