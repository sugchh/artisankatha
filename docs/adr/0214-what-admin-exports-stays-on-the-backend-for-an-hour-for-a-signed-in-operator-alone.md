---
status: accepted
---

# What Admin exports stays on the backend for an hour, for a signed-in operator alone

Admin exports orders, pieces, customers and stock as a file, and links it in a notice. An export of orders or of customers holds shoppers' names, emails and addresses. On 26 December 2026 the owner asked that such a file is for Admin alone. Medusa takes one provider of files for all of them, and a bucket at R2 is open to anybody as a whole or to nobody (ADR 0115).

## Where a file is kept

- **The store has a provider of its own for Medusa's File module**, `modules/files`, over Medusa's two. A file that Medusa calls public goes where it always went: to R2 when its settings are set, otherwise to the backend's `static` folder. Those are the photographs, from Admin's upload route and from the seed.
- **Any other file is private, and never leaves the backend.** It is kept in the folder `private` beside `static`, which nothing serves, whatever the settings say. These are the four exports (orders, pieces, customers and stock), and what an import of pieces writes between its check and its end.
- The key says which is which: Medusa's local provider, which writes the private ones, starts each with `private-` and the time. A photograph's key never starts so.

## How the operator gets it

- **Admin's notice links `GET /admin/private-files/:key`**, a path with no host, so it leads to the host that Admin is open on, whose cookie holds the operator's session. The browser saves the file under the name in the notice.
- **Medusa asks for a signed-in Admin user before the route runs.** Anybody else reads 401, a signed-in shopper too. As on each of Medusa's Admin routes, a secret API key counts as one, and the store makes none. The route gives private files alone, and says 404 for any other key.
- **No cache on the way keeps the answer** (`no-store`), Cloudflare's before Admin included.
- Medusa's route that gives a browser an address to upload to gives one in the bucket for a public file alone. For any other it names Admin's own upload route, as it does on a store without a bucket.

## An hour

- **A file can be downloaded for an hour from its last line on**, as long as a link works that Medusa signs to a file in a bucket. After that the route says 404, and that the operator can export again.
- **The backend deletes it within the next five minutes**, and as it starts it deletes those that a stopped backend left (`clearPrivateFiles`, which `instrumentation.ts` starts). No job of Medusa's does it: a job runs in any backend, and each has a disk of its own.
- The notice stays in Admin's list, as Medusa keeps every notice. It holds the file's name and its link, and nothing of what the file held.

## In production

- Caddy's Admin host hands `/admin/*` to the backend, and no other host does (ADR 0146), so nothing changes in the deploy's files.
- The folder is on the container's own disk, with no volume. A restart keeps it. A release makes a new container, and the exports of the last hour go with the old one: the operator exports again.
- **No backup of the store's own has an export.** The two providers get the database and the photographs (ADR 0149). The host's weekly copy of the whole server has one if it is made within that hour, as it has the database.
- The route reads a file whole before it sends it, so the browser knows its size and never keeps half of one.

## Tests

`exports.spec.ts` runs on a store with R2's seven settings, whose bucket is a stand-in in the test's process: the API that Medusa's provider calls, and a public address that gives any file in the bucket to anybody. Each of the four exports is run as Admin asks for it, and its file is read through the notice's link: by nobody, by a shopper, and by the operator. The orders' and the pieces' cases failed first, and so did those of the hour and the name. The cases of the caching, of the import and of what worked already (a photograph is stored, shown at its public address and deleted) went red on broken copies. On a store with the real R2, 26 December 2026, the four exports were read the same way, a photograph came and went, and a file whose hour was over was gone within five minutes. In a browser, `admin/exports.spec.ts` saves the orders and the pieces from Admin's notices, and the image check saves the pieces from a release's images behind Caddy (ADR 0162).

## Considered

- **A second bucket that is closed.** Rejected: one more bucket, token and pair of settings for the owner to make, and Medusa's link to a file in it opens for whoever has the link.
- **A volume, so that an export outlives a release.** Rejected: an export takes seconds to make again, and a file with shoppers' details is better gone.
- **A folder in memory.** Rejected: it takes the container's memory, and the database with the same details is on that disk anyway.

## Consequences

- The store runs one backend. A second one would have a folder of its own, and a notice's link could reach the wrong one.
- Admin's import of pieces from a CSV file is still refused at the upload (ADR 0115).
- At an update of Medusa, look at which files it calls public, and at how its local provider names a private one.
