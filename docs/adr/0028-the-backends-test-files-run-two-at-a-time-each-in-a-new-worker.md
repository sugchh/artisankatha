---
status: accepted
---

# The backend's test files run two at a time, each in a new worker

Every file of `apps/backend/integration-tests/http` starts Medusa through `medusaIntegrationTestRunner`, and part of the memory that a start takes stays in the process after the file ends. Until lesson 33 the files ran one after another in Jest's own process (`--runInBand`), so that memory added up: on 28 November 2026 the heap after each of the four files was 328, 496, 541 and 601 MB.

From lesson 33 `jest.config.js` gives `TEST_TYPE=integration:http` two workers and `workerIdleMemoryLimit: "1MB"`. After each file Jest compares the worker's memory with the limit, finds it higher, and starts a new worker for the next file. The old repo restarts its worker the same way (its ADR-239), with one worker. The owner chose two on 28 November 2026.

Two files can run at once because they share nothing today. The runner gives each file a database of its own, `medusa-<random id>-integration-<worker>`, and Medusa a free port. Redis holds only Medusa's sessions, each under a random id.

`--runInBand` is gone from `test:integration`. With the limit set, Jest 29.7 uses workers anyway, so the flag would say something that doesn't happen.

## Considered options

Measured on 28 November 2026 on the owner's Mac, the 37 tests in 4 files:

- Two at a time, each file in a new worker, chosen. 47.5, 48.3 and 50.0 s in three runs. Each file's heap was 225 to 522 MB in the first.
- One at a time, each file in a new worker, as the old repo does. 103 to 108 s in two runs. Each file's heap was 249 to 366 MB.
- One process for all files, as before. 104 s, and the heap grows by about 90 MB a file. The old repo's grew to 3,373 MB over 15 files. GitHub's 2-core runner for a private repo has 8 GB.

## Consequences

- The memory is two files' at most, however many files there are, and no file can leave anything in a process for the next one.
- GitHub's runner has 2 cores, and Postgres runs on them too, so the check gains less than the Mac does. Its first run shows how much.
- When round 4 puts Medusa's locks, events and workflows on Redis (#10), two files at once would share them. That change gives each worker a Redis database of its own, numbered by `JEST_WORKER_ID`.
- A `PORT` in the shell or in `.env` would give both workers one port, and the second file would fail to start. Neither file can read the other's data that way.
