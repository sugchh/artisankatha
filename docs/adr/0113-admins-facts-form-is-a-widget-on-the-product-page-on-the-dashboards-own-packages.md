---
status: accepted
---

# Admin's facts form is a widget on the product page, on the dashboard's own packages

Slice 31 in round 3. Lesson 104 gave a piece's facts a route, `GET` and `POST /admin/products/:id/details` (ADR 0111). The old store's operator types those facts in a widget on Admin's product page, Listing details: the saved facts, and an Edit button that opens a form in a drawer. This store brings that widget, with the five facts the table holds today and each variant's SKU. What the form holds is the owner's word (ADR 0112), so it has no Owner answer, no source and nothing to confirm.

## What this means

- `src/admin/widgets/listing-details.tsx` is a widget in Medusa's `product.details` zone. It reads and saves through the one route, and draws with Medusa's own UI kit as it is. DESIGN.md governs the storefront only.
- The widget lists the four facts as Medusa's own sections list a record: every row always shows, and "-" stands for a fact not saved yet. Dispatch days read "1 to 3", "2", "At least 2" or "Up to 7". While the facts load, each row holds a placeholder, so the widget keeps its height.
- The form opens in Medusa's `Drawer`, Medusa's pattern for editing a record. It holds stock nature, dispatch days at least and at most, cash on delivery, returnable, and a SKU for each variant. Closing a form that holds changes asks first, in the words of Admin's own drawers.
- Before a save, the form reads the shared schema and says under a field what to fix: days at least above days at most, or more than 365 days. A piece made to order shows cash on delivery and returnable off, and neither can change, with a note saying why. The shared `takesNoCashOrReturns` names that rule once, for the schema and the form. Anything else the route refuses, such as a SKU another piece holds, shows in Medusa's toast, and the drawer stays open.
- A save shows the facts the route answers without reading them again, and asks Medusa's own Variants section to read its list again, since it shows a SKU the save wrote.
- Every Admin action saves through one mutation, `useAdminMutation`, brought from the old store: pressed with no connection, it fails at once with one offline message and sends nothing, then or later. React Query's default would hold the save and send it when the connection returned, with nobody waiting for it.
- The widgets have a type check of their own, `src/admin/tsconfig.json`, which the backend's `npm run typecheck` runs after the server's.

## The dashboard's packages

A widget runs inside Medusa's dashboard and shares its packages. React Query is the sharpest case: a widget's `useQuery` finds the dashboard's `QueryClient` only while one copy of React Query exists.

- The backend names, as devDependencies, the packages its widgets import: `@medusajs/ui` 4.3.1, `@medusajs/icons` 2.23.1, `@medusajs/js-sdk` 2.23.1 and `@tanstack/react-query` 5.107.1 at the versions `@medusajs/dashboard` 2.23.1 pins, and `react` 19.3.1 and `@types/react` 19.3.3 at the storefront's. The lockfile already held each of them, so the install downloads nothing.
- `scripts/admin-packages.test.mjs` fails if a named version differs from the dashboard's pin, or if the lockfile holds a second copy of any of them, or of React.
- Dependabot ignores `@tanstack/react-query`, so its version moves only with Medusa's, by ADR 0017's recipe. The ignore covers its security updates too: an advisory for it means a hand update beside Medusa's.

## The old tests

- `admin/lib/__tests__/mutation.unit.spec.ts` comes whole.
- `admin/lib/__tests__/listing-form.unit.spec.ts`: by ADR 0112, its cases about a fact's source, an owner answer and a reference are deleted, and the case that posts the facts loses its sources line. The cases about a SKU suggestion and a photograph's credit wait for slice 32, and the case about text fields cleared waits for slice 41. The answer's photographs and readiness in its builder wait under `@ts-expect-error slice 32`. Three cases of the store's own say what the form says before a save.
- `tests/e2e/admin/listing-details.spec.ts`: by ADR 0112, the owner answers and the care confirmation are deleted, and a blank making method stands where the old journeys said "unconfirmed". The old journeys wait for slices 41, 76 and 33. Their helper takes a `photographed` option: an upload lands in the backend's static folder, which a run never empties, so the store's own journey leaves it out. That journey saves the facts and a SKU, reads them back after a reload, saves a piece made to order, is refused before a save, and can't give a second piece the same SKU.
- Admin's browser cases run after both browse projects, as the bag's do: each facts save drops the catalogue for every page (ADR 0051).

## Considered options

- The dashboard's packages, named at its versions and kept equal by a test, chosen.
- The packages left unnamed. Medusa's docs say not to install React Query, since the dashboard brings it, and allow it as a devDependency at the dashboard's version. Unnamed, the imports work while npm hoists the dashboard's copies to the root, and nothing would notice when that stopped: ADR 0017 is the record of npm moving Medusa's packages once.
- Plain `fetch` and plain HTML. A request without the SDK's session handling fails Admin's authentication, and the widget would look unlike every section around it.
- An Admin page of its own for the facts. The operator would leave the product to type its facts, and Medusa's widget zone exists for this.
- The form inline in the widget. Medusa edits every product section in a drawer, and the widget would grow to the form's height on every visit.

## Consequences

- The check type-checks the widgets but doesn't build Admin: `medusa build` comes with round 4's image. The browser tests run Admin through Vite's dev server, as `medusa develop` does.
- Admin's browser cases add about 20 seconds to the check's browser step, after the browse projects.
- The widget names one of the dashboard's own query keys, `product_variants`, its key for a product's variants list in Medusa 2.23.1. The browser journey checks that a saved SKU shows in the Variants section, so a Medusa release that renames the key fails the check.
