---
status: accepted
---

# A draft pull request starts no check

The check costs about 49 minutes of runner time on each push to a pull request (ADR 0128: pull request 277's took 49 min 18 s), and a private repo on GitHub Free has 2,000 minutes a month. A pull request that is pushed four times costs about 200 of them. Most of those pushes happen while the work is still changing.

GitHub's `pull_request` event runs on `opened`, `synchronize` and `reopened` unless the workflow names its types, and a pull request opened as a draft fires them like any other. The pull request's own `draft` field says whether it is one.

The owner chose on 16 December 2026 that a draft starts no check, as the old repo's `ci.yml` did:

- `ci.yml` names the types `opened`, `synchronize`, `reopened` and `ready_for_review`, so marking a draft ready starts the check.
- The one job runs only when `github.event.pull_request.draft` is false. A skipped job never starts a runner, and GitHub bills Actions by a runner's time.

The pre-push hook still runs `npm run check` in a fresh clone before each push (ADR 0013), so a draft's pushes are checked on the Mac.

## Considered options

- Skip the job while the pull request is a draft, chosen.
- A filter on the workflow's trigger. `paths` and `branches` filter by file and branch, and none of them sees whether a pull request is a draft.
- Leave every push checked. That spends the minutes Issue 278 sets out to save.

## Consequences

- A pull request can be opened early as a draft, with `gh pr create --draft`, and pushed as often as needed. `gh pr ready` starts its check.
- A draft's check shows as skipped, and GitHub counts a skipped job as passed. A draft can't merge, but for the seconds after `gh pr ready`, before the new run appears, the skipped check is the only one: `gh pr checks --watch` would end at once, and a merge after it would go in unchecked. So after `gh pr ready`, wait until the check shows as pending, then watch it.
- A pull request opened ready, as the lessons have opened them, runs its check at once, as before.
