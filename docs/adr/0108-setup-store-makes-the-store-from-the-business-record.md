---
status: accepted
---

# setup-store makes the store from the business record, and checks it without writing

Slice 26 in round 3. Since lesson 4, `setup-store` has named the store, given it the rupee and the region India, and read the publishable key Medusa's boot made. It changed Medusa's defaults only by the store's name, and nothing could ask it what was missing without writing.

## The run

- `runSetupStore(container, { appEnv, check })` is the whole run, as in the old store. It returns the live publishable key and the list of what was missing when the run began. The script's default export parses `-- --check` and refuses any other word. `setupStore(container)` stays for the backend's tests and the browser stack, and returns the key.
- Each record is read first and written only when it is missing: the store in rupees, the sales channel, the publishable key, the region India, its two ways to pay, the warehouse and its link to the sales channel, the default shipping profile, and delivery in India.
- `--check` reads the same records, writes nothing, logs `missing:` for each, and exits 1 while anything is missing. A run logs `created:` for each.
- Medusa's boot makes a store named "Medusa Store", a channel named "Default Sales Channel" and a key named "Default Publishable API Key". The run takes them as the store's own: the channel and the key are renamed `ArtisanKatha Storefront`, from the business record's trade name, and the store is renamed `ArtisanKatha` only while it holds Medusa's name, so a name the operator chose in Admin stays. Renaming the key keeps its token, so a storefront's `.env.local` needs no change.
- A key the operator renamed in Admin keeps its name. With no live key linked to the channel, the run makes one, so a revoked key is replaced. Every run ends with `MEDUSA_PUBLISHABLE_KEY=<the key>`, or a line saying there is none yet.
- The delivery workflow no longer makes the warehouse. setup-store finds it or makes it and links it to the channel, and the workflow takes its id. The workflow still makes the zone, the links and the option together, or undoes them.

## Production never invents a warehouse

In development and tests the run makes the demo studio. In production it refuses, before its first write, while no stock location exists or the one there lacks an address line, a city, a state, a PIN, the country or a phone, or holds a wrong state code, PIN or country. The refusal names the missing field and Admin's Locations page. `--check` lists the same reason as a missing warehouse.

## The old spec

`integration-tests/http/setup-store.spec.ts` is now the old store's file. Of its 14 cases, two run as they are: the payment providers (with the change below) and production's refusal to invent a warehouse. Twelve wait for the slice that brings what they check (ADR 0011): GST (slice 35), Shiprocket (40, 65), the pause and the store's switches (47), the return reason (66) and the Admin roles (76). The waiting cases name `ADMIN_ROLES` and `SUPER_ADMIN_ROLE` under `@ts-expect-error`, as does one call that passes `parent_ids`, which Medusa 2.23's role update no longer takes. Two callbacks over a region's `payment_providers` name their parameter's type: Medusa writes Query's types only when its dev server runs, so in a fresh clone, as on GitHub's runner, the parameter would be an implicit `any`. The old spec's first two cases check every slice's records at once, so two cases of the store's own prove slice 26's part of them until the last of those slices lands: the store, the channel, the key, the region, the studio and the option, a second run that changes nothing, `--check` on a fresh database, and a revoked key replaced.

The payment providers' case expects Medusa's own system provider to stay beside the store's two after the operator adds it in Admin. ADR 0100 takes it off, because a session opened with it skips the store's cash rules. So that case's last part expects the run to name `pp_system_default` as taken off and to leave the region with the store's two only. Its title says so.

## Left for later

- The old store holds one run at a time with Medusa's locking module and sends a run's events as one group. Both matter once a deploy runs setup-store (round 4).
- Two names differ from the old store's, and the first case expects the old ones when it runs: the studio is "Studio (demo address)", where the old store says "Studio warehouse (demo address)", and the shipping profile keeps Medusa's "Default Shipping Profile".

## Considered options

- Keep the store's own three cases and leave the old file out until slice 76. The payment providers and production's warehouse rule would wait seven lessons with no test, though both can run now.
- Turn the old first two cases on now, with the later slices' lines taken out. That changes old tests for parts that aren't wrong, only missing, which ADR 0011 doesn't allow.
