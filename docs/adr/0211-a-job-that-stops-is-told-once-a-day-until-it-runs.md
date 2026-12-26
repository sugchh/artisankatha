---
status: accepted
---

# A job that stops is told, once a day until it runs

The store has two jobs. The reconciler finishes late payments, every two minutes (ADR 0138), and the follow-up job does what an order is still owed, every five (ADR 0164). Whatever fails inside one is reported. A run that never ends, or that nothing starts, reported nothing: the shop looked well, `/health` answered, and late payments and refunds waited unseen. Since ADR 0193 the backend puts back a schedule that Redis lost, which is one way of stopping. The operator now hears of a job that has stopped, whatever stopped it.

## When a job has stopped

- **Each job writes when its last run ended**, in Redis (`runJob`, `lib/jobs.ts`), whether the run did its work or failed by itself. A failure is reported already, under a label of its own.
- A run that didn't get the job's lock, since another held it or Redis couldn't be asked for it, did nothing and is no end. Neither is one that was given up for holding its lock for a quarter of an hour (ADR 0167): the next run can meet what it waited for.
- **A job has stopped once its last end is more than 3 times its interval ago, and more than 15 minutes.** For both jobs that is 15 minutes today. `job_silent` names the job and since when no run of it has ended.
- **It is told once a day until a run ends**, each time in an issue of its own at Sentry, so that each report emails (ADR 0150). When the job runs again and then stops again, that is another stop: it is told once its 15 minutes are over, and not a day later. When it was last told is in Redis too, so a restart in between doesn't repeat it.

## What doesn't set it off

- **A start.** The time counts from the backend's own start when that is later. So a release, a restore, or a server that was off for a day sets nothing off, and a job that doesn't run after the start is told 15 minutes after it.
- **A Redis that was emptied.** A time that Redis has lost reads as now. The schedules come back within half a minute (ADR 0193), and `redis_emptied` tells of that.
- **A machine that stood still** while the backend ran, such as a laptop that slept or a server that its host paused. The look notices that its own last one is minutes ago, and counts from then on. It does the same when the server's clock was set back. The jobs do stop then, since their next runs wait in Redis for the time that the clock had, and a restart of the backend starts them: the operator is told a quarter of an hour later.
- **A long outage of Razorpay.** Every visit of the reconciler then waits for an answer, and one run over many attempts could take longer than the 15 minutes. So **a run starts no new visit after five minutes**, and the next one begins with those that it left: the attempt that has waited longest is first. The last look at an attempt that had ended (ADR 0190) comes after the others, since one that Razorpay doesn't answer leaves no time behind and would be first each time. A payment that waits for a cash order (ADR 0205) leaves none either, and is first at each run for the ten minutes at the most that it waits. The follow-up job stops at its time already (ADR 0168).

## Who looks

- **The look isn't a job**, since jobs are what stopped. The timer that puts lost schedules back (ADR 0193) takes it, every 30 seconds, in the backend's own process. Neither look waits for the other.
- **It needs neither the database nor Redis to tell.** The report goes to the log and to Sentry alone. While Redis doesn't answer, no job starts, and the look goes by what it remembers of each job. It then says that Redis doesn't answer.
- `/health` stays as it is, so that nothing takes a shop that sells out of service for a job that stopped.
- **What tells of the look itself is that the backend answers.** The timer lives as long as the process does: when it stops, the process has gone or hangs, and `/health` doesn't answer either. The guide sets up nothing outside the server that asks for it. Whoever wants an email of that points a monitor at it, which needs no change here.

## Tests

- `events-and-locks.spec.ts`: the two jobs on the booted backend, with Redis, and Sentry's stand-in beside it: one that hangs, one that nothing starts, one that is skipped, one that fails, a start after a day away, a clock that was set back, a restart after it was told, and an emptied Redis.
- `reconcile.spec.ts`: an hour and more of Razorpay away, by the store's clock, with the runs' order and the look after each.
- `silent-jobs.unit.spec.ts`: the timer with a Redis that doesn't answer, a machine that stood still, a clock that was set back, and the list of the jobs held to the schedules in `src/jobs`.
- They failed first, or went red on copies that each broke one rule. No old case changes.
- In real time, on a store with the development keys and the real Sentry, 26 December 2026. While another held the reconciler's lock, it was told a quarter of an hour after its last end, and the follow-up job wasn't. With Redis stopped, both were told a quarter of an hour after their last ends, each once, and ran again by themselves once Redis was back. With Postgres stopped, every run ended, failed and was reported, so neither was told as a job that stopped. `/health` answered 200 all along.

## Considered options

- **Sentry's own monitor for scheduled jobs**, or a monitor for each job at the host that watches the backups (ADR 0149): each run would call an address outside, and silence would be the alarm. It would hear of a dead backend too. Rejected for now: a call to somebody else every two minutes, one more thing to set up for each job, and a false alarm at each release that takes longer than the wait.
- The time of the last end in the database. Rejected: a database that doesn't answer is one of the things that stop a job.
- `/health` failing while a job is silent. Rejected: a release would go back over a job that Razorpay or a lock holds up, and the shop sells without its jobs.
- An alarm after 3 missed runs alone. Rejected: 6 minutes for the reconciler, which a run that ends well can take while Razorpay is slow.

## Consequences

- A new job needs its line in `JOBS` (`lib/jobs.ts`). `runJob` takes no other name, and a case holds the list to the files in `src/jobs`.
- A run that hangs is told a few minutes before it is given up. When the next run ends well, nothing more is told, and the operator has read of a job that is running again.
- A backend that restarts again and again within 15 minutes never tells of its jobs. Docker's list says that it restarts.
- This adds to ADR 0193 and to ADR 0138. No package is added, and no migration.
