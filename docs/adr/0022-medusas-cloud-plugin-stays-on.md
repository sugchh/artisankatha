---
status: accepted
---

# Medusa's cloud plugin stays on

Medusa 2.22.7 loads a plugin, `@medusajs/cloud`, in every project, without a line in `medusa-config.ts`. When Admin asks the backend for announcements, the backend fetches them from `api.prod.medusajs.cloud`. The request carries no data of the store. The owner chose on 26 November 2026 to leave the plugin on (Issue 78, item 4).

## Considered options

- Switch it off with a `plugins` entry in `medusa-config.ts`: `resolve` set to the plugin's name, and `options: { disabled: true }`. Admin would show no announcements, and the backend would make no call to Medusa's servers.

## Consequences

- The plugin is among the 15 moderate findings of `npm audit`, through advisories that the tree already had.
- A Medusa update that changes what the plugin sends is read in the pull request that brings it.
