---
status: accepted
---

# The check may run for 20 minutes

ADR 0027 gave the one check 15 minutes. Pull request 121's check took 14 min 52 s (run 46431075196), 8 seconds under the limit: install 54 s, `npm run check` 68 s, the backend's tests 96 s, the browsers 30 s, the browser tests 106 s and the speed budget 512 s. Pull request 119's took 12 min 33 s the same day.

Most of the difference came from the runner. Steps that pull request 121 didn't change were slower too: the build's type check went from 9.2 to 14.5 s, and the backend's tests from 72 to 96 s. The next slow runner would stop the check, and a stopped check blocks the merge.

The owner chose on 30 November 2026, at 19:35, to raise the limit to 20 minutes. `timeout-minutes: 20` in `ci.yml` says so, and `CONSTRAINTS.md` names the limit.

## Considered options

- 20 minutes in the one job, chosen. A passing run costs the same minutes as before.
- 15 minutes, and a re-run when a slow runner stops the check. Each stop costs 15 minutes of waiting and 15 of the free tier's minutes.
- A second job for the speed budget, or fewer Lighthouse runs a page. ADR 0027 rejected both: the brief keeps the check one job, and one run a page has no median.

## Consequences

- About 5 minutes of room on a slow runner. The rows that come back in round 3 add about 32 seconds each, and a photograph's row about 1.5 minutes (ADR 0044). The question comes back before the check passes 17 minutes on a fast runner.
- GitHub Free gives the account about 2,000 minutes a month on the 2-core Linux runner. The check ran 58 times in November 2026, for about 315 minutes.
- A check that hangs is stopped 5 minutes later than before.
