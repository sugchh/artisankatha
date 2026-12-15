---
status: accepted
---

# The check may run for 50 minutes

ADR 0102 gave the one check 40 minutes, and said the question would come back before the check passed 37 minutes. Pull request 273's check took 35 min 53 s (run 49569129752), 4 min 7 s under the limit: install 47 s, `npm run check` 134 s, the backend's tests 498 s, the browsers' install 28 s, the browser tests 681 s and the speed budget 736 s. The three before it took 28 min 55 s (pull request 266), 25 min 10 s (268) and 30 min 53 s (270).

Lesson 114 turns on the search page's speed row, which loads its page six times beside the 42 loads of today, and adds a browser file of 12 cases at two widths. Together they put a check like run 49569129752 near 38 minutes, and a slow runner adds minutes to every step, as ADR 0049 found. A stopped check blocks the merge.

The owner chose on 15 December 2026 to raise the limit to 50 minutes. `timeout-minutes: 50` in `ci.yml` says so, and `CONSTRAINTS.md` names the limit.

## Considered options

- 50 minutes in the one job, chosen. A passing run costs the same minutes as before.
- 40 minutes, and a re-run when a slow runner stops the check. Each stop costs 40 minutes of waiting and 40 of the free tier's 2,000 a month.
- A second job for the speed budget. The course keeps the check one job (ADR 0027).

## Consequences

- About 12 minutes of room again. The question comes back before the check passes 46 minutes.
- The speed budget is the longest step, and a row with a photograph loads its page six times: three at full speed and three with Chrome slowed (ADR 0044). Whether the slowed loads alone can judge such a row is the first thing to try before the next raise (Issue 118).
- A check that hangs is stopped 10 minutes later than before.
