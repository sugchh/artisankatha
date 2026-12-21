# Coding standards

The judgement rules that code keeps to and a review applies, beside `CONSTRAINTS.md`, the ADRs and `CONTEXT.md`. A rule that a check can hold belongs in the check, as a lint rule, a hook or a test, and not here.

## Stand-ins answer as the real tool does

A stand-in is a script on a test's `PATH` in place of a real command, such as `docker`, `git`, `ssh`, `gh` or `curl`, so that no test reaches an outside service. It answers what the real command answers, line for line.

- Where the real command runs on this machine with no network and no daemon, such as `docker compose config`, `git` or `ssh -G`, a test runs it once and holds the stand-in's answer to the real one.
- Where the real command can't run here, the stand-in answers as its manual says, and the case names the manual.
- Where code can run under stand-ins, the test runs it. A case that reads a script's text checks what the script says, and only a run checks what it does.

The lesson: Docker's stand-in answered `config --images backend` with one name, where the real Compose prints three, so a bug that stopped every release passed every test. `compose.test.mjs` now holds the stand-in to the real Compose's list.

## Each step of an unattended run survives the run's end

An unattended run is one that nobody watches: over SSH, from CI, or as root on the server. Each of its steps survives a cancelled run, a timeout, a lost connection, and a second run starting beside it. For each step, a review asks what happens when the run ends right there, and when a second run starts right then.

- A step that must finish once it starts runs apart from the connection, as the switch runs as a service of its own (`systemd-run --wait`) whose lines the run only follows.
- A step that two runs must not share takes a lock, as the switch takes `switch.lock` with `flock`, and says that it waits.
- The run tried again reaches the same end from whatever a stopped run left.

The lessons: a deploy died at its next write after its connection dropped, halfway through the store's step, and two deploys migrated the database at once.

## A review keeps the old cases

A case that a change didn't set out to change stays as it was, and a case from the old store changes only as ADR 0011 says. To see which old cases a change touched, run:

```sh
node scripts/changed-cases.mjs <base>
```

- `<base>` is the commit the change started from, such as `$(git merge-base main HEAD)`.
- It prints one line for each case that `<base>` holds and the working tree changed or removed: changed or removed, the file and line, and the case's name. No line means no old case changed.
- A review holds each line to the cases the ticket or the ADR names.
- When it can't read a file's cases, it names the file and exits 1. Compare that file's cases by hand.
