---
status: accepted
---

# The backend tells the storefront through a subscriber, with the store's secret

Lesson 47 kept the catalogue in the storefront's cache for an hour, and gave it `POST /api/revalidate`, which drops a tag for a caller with `REVALIDATE_SECRET` (ADR 0050). A change in Admin still waited up to an hour, or for a `curl` by hand. Lesson 48 makes the backend call the route after each change, as the old store does (its ADR-108).

- A subscriber, `src/subscribers/storefront-revalidate.ts`, listens to Medusa's workflow events for what the catalogue's reads show: products, their variants, options and option values, types, categories, collections, inventory items and inventory levels. The names come from Medusa's own constants, checked in Medusa 2.22.7. A price changes in the bulk price editor, which emits `product-variant.updated`.
- In Medusa 2.22.7, adding pieces from a collection's page, a category's page or a sales channel emits `product.updated`. The old store, on 2.21.1, found no workflow event for these, and listened to three module events in their place (`product.product.updated` and the product and sales channel link's `attached` and `.detached`). This store doesn't: they only repeated `product.updated`, so one edit made two calls.
- Since 24 December 2026 it listens to the price lists' events too, which Medusa has since 2.21.3: a sale made, changed, ended or deleted in Admin shows on the next request, as any price does. A list that starts or ends by its own date emits nothing, since no workflow runs then. The shop's pages show the new price once their copies end: the backend's lives an hour, and the storefront's an hour from when it read that, so two hours at the longest on a page that is visited. The bag, the checkout and Pay ask Medusa itself, so they have the price of the minute (ADR 0194).
- A change to the store emits no workflow event, so the store module's own `store.store.updated` stands in. It and the region's workflow events drop `settings`. Every other event drops `catalog`. The region's events are this store's own: the storefront keeps the region's id under `settings`, and the old store's subscriber doesn't listen to them.
- One helper, `lib/storefront-revalidate.ts`, posts `{ "tags": [...] }` to `STOREFRONT_INTERNAL_URL` with `Authorization: Bearer <REVALIDATE_SECRET>`, and gives up after 5 seconds. A refusal, a network failure or the timeout is one warning, `storefront revalidate <tags> failed <status|network>`, and never an error. Nothing retries the call, and the change in Admin stays saved.
- `STOREFRONT_INTERNAL_URL` and `REVALIDATE_SECRET` are required at every run (`config/env.ts`). The address is on the store's own network, so plain http is allowed in production too, as the old store allows it. The secret is 32 characters or more, as `JWT_SECRET` is, and production refuses `.env.example`'s value. `.env.example` holds the storefront's development value, so `npm run dev` and both kinds of test start with no step.
- The backend's tests set `STOREFRONT_INTERNAL_URL` to `http://127.0.0.1:9`. Port 9 is one of the Fetch standard's bad ports, so `fetch` refuses it before it connects, and no test reaches a storefront that runs on the same machine.
- The browser tests' backend makes an operator with `medusa user`, and the revalidate journey signs in as it. The journey runs in a Playwright project of its own, after both browse projects: each change it makes drops the catalogue for every page, as the old store's ADR-108 found.

These old tests change, and this ADR is their reason:

- `lib/__tests__/storefront-revalidate.unit.spec.ts`: each call passes the secret, and the first case reads the `Authorization` header, since ADR 0050 gave the route a secret.
- `config/__tests__/env.unit.spec.ts`: the production values gain `REVALIDATE_SECRET`.
- `integration-tests/http/storefront-revalidate.spec.ts`: `setupStore` takes the place of the old `runSetupStore`. Two cases of this store's own say that a piece added from a category's page drops `catalog`, and a region change drops `settings`.
- `tests/e2e/browse/revalidate.spec.ts`: the old journey edits a Sabai basket and watches the Sabai craft page. The craft pages come with slice 41, so this one edits the scarlet spectacle case and watches the shop, a cached read of its own.

## Considered options

- A subscriber on Medusa's events, with the store's secret, chosen.
- The old store's three module events beside the workflow events. In 2.22.7 they repeat `product.updated`, so each title edit called the storefront twice.
- Module events for every change, such as `product.product-variant.updated`. They fire once for each changed row, and repeat the workflow events where those exist. The old store rejected them too.
- A subscriber that throws. Medusa's local event bus logs the error and moves on. The old store's Redis event bus retries a subscriber that throws, so a storefront that is down would pile up retries. A missed call heals within the hour anyway.
- A hook on each workflow that Admin runs. Some of Medusa's workflows offer one, such as `updateProductsWorkflow`'s `productsUpdated`, and others don't: the inventory levels' workflow has none. The events cover every change in one file. Slice 30 adds a step at the end of the store's own workflow for a piece's facts, where the save must wait for the storefront.

## Consequences

- An edit shows on the next request after the subscriber has run. Medusa emits the event once the workflow has finished, and Admin's save doesn't wait for the subscriber. In the browser journey on 1 December 2026 the whole edit, the wait for the shop and the check of the piece's page took 385 ms.
- A title edit makes one call. With the old store's module events it made two, measured on 1 December 2026.
- Medusa emits one event for each changed row, so a change to 300 pieces at once, such as an import, makes 300 calls. Each one drops the same tag. Lesson 48's Issue holds the fix: one call for all of them, after a short wait.
- A backend whose secret differs from the storefront's logs `failed 401` at every change, and the shop waits up to an hour. A backend that runs without a storefront, such as `medusa exec` for the seed, logs one warning for each event.
- Medusa runs the subscriber on its local event bus, in the backend's own process. The production event bus comes with round 4.
