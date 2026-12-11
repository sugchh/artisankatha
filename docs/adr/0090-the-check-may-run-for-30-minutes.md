---
status: superseded by ADR 0102
---

# The check may run for 30 minutes

ADR 0082 gave the one check 25 minutes, and said the question would come back before the check passed 22 minutes on a fast runner. Pull request 203's check took 23 min 5 s (run 48057700759), 1 min 55 s under the limit: install 53 s, `npm run check` 92 s, the backend's tests 116 s, the browser tests 461 s and the speed budget 603 s. The two checks before it took 19 min 19 s and 21 min 30 s.

Lesson 85 adds a backend test file, and each file starts Medusa. Lesson 86 adds the limit on tries, with backend and browser cases. A slow runner adds minutes to every step, as ADR 0049 found, and a stopped check blocks the merge.

The owner chose on 8 December 2026 to raise the limit to 30 minutes. `timeout-minutes: 30` in `ci.yml` says so, and `CONSTRAINTS.md` names the limit.

## Considered options

- 30 minutes in the one job, chosen. A passing run costs the same minutes as before.
- 25 minutes, and a re-run when a slow runner stops the check. Each stop costs 25 minutes of waiting and 25 of the free tier's minutes.
- A second job for the speed budget, or fewer Lighthouse runs a page. ADR 0027 rejected both: the brief keeps the check one job, and one run a page has no median.

## Consequences

- About 7 minutes of room again. The question comes back before the check passes 27 minutes on a fast runner, and with it whether the speed budget's ten minutes can be cut.
- A check that hangs is stopped 5 minutes later than before.
