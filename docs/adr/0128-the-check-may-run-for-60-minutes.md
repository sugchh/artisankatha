---
status: superseded by ADR 0142
---

# The check may run for 60 minutes

ADR 0124 gave the one check 50 minutes, and said the question would come back before the check passed 46 minutes. Pull request 277's check took 49 min 18 s (run 49765850429), 42 s under the limit: install 52 s, `npm run check` 3 min 20 s, the backend's tests 11 min 5 s, the browsers' install 31 s, the browser tests 17 min 14 s and the speed budget 15 min 39 s. Pull request 275's took 41 min 51 s the day before.

Lesson 116 adds the email journey to the backend's tests, about 20 s, and its fake SES starts once for all of them. A check like run 49765850429 would then end within seconds of the limit, and a slow runner stops it. A stopped check blocks the merge.

The owner chose on 16 December 2026 to raise the limit to 60 minutes. `timeout-minutes: 60` in `ci.yml` says so, and `CONSTRAINTS.md` names the limit.

## Considered options

- 60 minutes in the one job, chosen. A passing run costs the same minutes as before.
- Fewer minutes first, as ADR 0124 asked. Issue 278 lists the ways, from a check that waits while a pull request is a draft to fewer loads of a photograph's speed row, each with a measurement and an ADR. The owner planned them for a lesson of their own, so lesson 116's check needs the room now.
- A second job for the speed budget. The course keeps the check one job (ADR 0027).

## Consequences

- About 10 minutes of room again. The question comes back before the check passes 55 minutes.
- The browser tests and the speed budget take 33 of the 49 minutes. Issue 278's items come before any further raise.
- A check that hangs is stopped 10 minutes later than before.
