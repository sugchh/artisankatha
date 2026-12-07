---
status: accepted
---

# The check may run for 25 minutes

ADR 0049 gave the one check 20 minutes, and said the question would come back before the check passed 17 minutes on a fast runner. Pull request 188's check took 19 min 44 s (run 47849103256), 16 seconds under the limit: install 54 s, `npm run check` 84 s, the backend's tests 115 s, the browser tests 336 s and the speed budget 531 s. The three pull request checks before it took 16 min 18 s, 17 min 33 s and 19 min 26 s.

The browser suite and the speed budget grow with each lesson, and a slow runner adds minutes to every step, as ADR 0049 found. The next slow runner would stop the check, and a stopped check blocks the merge.

The owner chose on 7 December 2026 to raise the limit to 25 minutes. `timeout-minutes: 25` in `ci.yml` says so, and `CONSTRAINTS.md` names the limit.

## Considered options

- 25 minutes in the one job, chosen. A passing run costs the same minutes as before.
- 20 minutes, and a re-run when a slow runner stops the check. Each stop costs 20 minutes of waiting and 20 of the free tier's minutes.
- A second job for the speed budget, or fewer Lighthouse runs a page. ADR 0027 rejected both: the brief keeps the check one job, and one run a page has no median.

## Consequences

- About 5 minutes of room on a slow runner again. The rows that come back in round 3 add about 32 seconds each, and a photograph's row about 1.5 minutes (ADR 0044). The question comes back before the check passes 22 minutes on a fast runner.
- A check that hangs is stopped 5 minutes later than before.
