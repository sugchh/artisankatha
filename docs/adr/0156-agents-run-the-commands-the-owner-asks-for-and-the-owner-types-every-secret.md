---
status: accepted
---

# Agents run the commands the owner asks for, and the owner types every secret

Until now the owner ran every git and GitHub command that changes something: commit, push, merge, rebase, tag and release. An agent edited files, ran the checks, and handed the rest back. `AGENTS.md` said so from pull request 224, with no record of its own, and later records took it as given. On 21 December 2026, in the retro of spec #325's round, the owner chose that agents run the commands, and approved nine improvements with it. This records the rule and one of the nine, the test-first practice for code that already works. It replaces `AGENTS.md`'s old rule, and the lines of earlier records that Consequences lists.

## Who runs what

- An agent runs every command the owner asks for, git and GitHub included: commit, push, merge, a pull request, an issue, a release. The owner runs none by hand.
- The owner types every secret: into `apps/backend/.env`, `apps/storefront/.env.local` and `deploy/.env`, into `settings.sh` on the server and the password `sudo` asks for there, and into GitHub's secrets. A key an agent types, or reads from a message or a file, stays in the agent's transcript, which keeps it after the session ends.
- A step on the server needs `ops`'s key, which the owner's Mac holds (ADR 0147). An agent runs it from the Mac when the owner asks. The step stays the operator's: GitHub's `release` still runs one program alone (ADR 0153).
- The guards stay as they are. `.githooks/pre-push` refuses a push to `main` and every `v*` tag, so a change reaches `main` through a pull request and a tag comes from the release's run (ADRs 0152 and 0153). An agent still asks the owner first for a change a shopper sees, a new dependency or an architecture decision.
- The hooks run in every clone where `npm ci` set `core.hooksPath` (ADR 0012), a cloud session's too, so they hold an agent's commits and pushes as they held the owner's.

## A case for code that already works

- A test still comes first and fails first. A case written for code that already works, such as an old store's case or a case for a guard that is already there, passes the first time it runs, and a case that has never been red may test nothing.
- So the case goes red on a deliberately broken copy of the code, such as one with the guard's line taken out, then green on the real one. The broken copy is never committed.

## Considered options

- The owner keeps git and GitHub's commands, as before. Rejected by the owner: every commit, push and merge waited for the owner at a terminal.
- Agents type the secrets too, from a message or a file the owner shares. Rejected: the value stays in the agent's transcript.
- A case for code that already works may pass the first time it runs, as the owner accepted for spec #325's round. Rejected for the rounds after it: nothing shows that the case can fail.

## Consequences

- `AGENTS.md`'s "Who does what" says the rule, and its "A test comes first" line the broken copy, as `CONSTRAINTS.md`'s floor and the pull request template do. `CONSTRAINTS.md`'s rows for the hooks say "wherever it's made" in place of "on the owner's Mac".
- `deploy/README.md` and `deploy/host/README.md` say who runs their commands and who types each secret, and give `gh` for the release pull request, the button and a re-run.
- Each `sudo` on the server asks for `ops`'s password in a terminal, so that a stolen key alone doesn't give root (ADR 0147). An agent's shell gives the owner no terminal to type it into, so until a way round is chosen, a step on the server needs the owner at the Mac's terminal for the password.
- What no longer holds:
  - `AGENTS.md`: the owner running every git and GitHub command that changes something.
  - ADR 0013: the hook running on the Mac only.
  - ADR 0014: the owner merging a bot's pull request. The owner still decides, and an agent merges it when asked.
  - ADR 0152: `npm run check:clean` for the owner to run by hand. An agent runs it when asked.
  - ADR 0153: the owner committing, pushing and merging the release pull request, and the four steps for the owner. An agent runs them when asked. Going back by hand, and the urgent fix with `no-backup` by hand on the server, mean from the Mac with `ops`'s key, still the operator's step.
- No package is added.
