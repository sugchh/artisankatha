---
status: accepted
---

# The check may run for 40 minutes

ADR 0090 gave the one check 30 minutes, and said the question would come back before the check passed 27 minutes on a fast runner. Pull request 228's second check took 27 min 56 s (run 48759309747), 2 min 4 s under the limit: install 51 s, `npm run check` 114 s, the backend's tests 284 s, the browser tests 523 s and the speed budget 635 s. It failed in the speed budget, the last step, on the order's page (ADR 0101). The three checks before it took 25 min 32 s (pull request 222), 26 min 35 s (224) and 25 min 11 s (226).

The fix for that failure loads the order's page again with Chrome slowed, three loads of about 22 s, so about 66 s more. Lesson 97 adds about 40 s more. That puts a check like run 48759309747 near 29 min 42 s, and a slow runner adds minutes to every step, as ADR 0049 found. A stopped check blocks the merge.

The owner chose on 11 December 2026 to raise the limit to 40 minutes. `timeout-minutes: 40` in `ci.yml` says so, and `CONSTRAINTS.md` names the limit.

## Considered options

- 40 minutes in the one job, chosen. A passing run costs the same minutes as before.
- 30 minutes, and a re-run when a slow runner stops the check. Rejected: the next two lessons would put a check at the limit, and each stop costs 30 minutes of waiting and 30 of the free tier's minutes.
- A second job for the speed budget. Rejected: the course keeps the check one job (ADR 0027).

## Consequences

- About 10 minutes of room again. The question comes back before the check passes 37 minutes, and with it whether the speed budget's ten and a half minutes can be cut.
- A check that hangs is stopped 10 minutes later than before.
