import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import {
  createLinksWorkflow,
  createRbacRolesWorkflow,
  createStockLocationsWorkflow,
  createUsersWorkflow,
  deleteShippingOptionsWorkflow,
  dismissLinksWorkflow,
  revokeApiKeysWorkflow,
  updateApiKeysWorkflow,
  updatePricePreferencesWorkflow,
  updateRbacRolesWorkflow,
  updateRegionsWorkflow,
  updateStockLocationsWorkflow,
  updateStoresWorkflow,
  updateTaxRegionsWorkflow,
} from "@medusajs/medusa/core-flows"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { runSetupStore } from "../../src/scripts/setup-store"
// @ts-expect-error slice 76: the helpers hold no Super Admin role yet
import { SUPER_ADMIN_ROLE, signInOperator } from "../helpers/admin"
import { snapshot } from "../helpers/snapshot"

jest.setTimeout(180_000)

// The seam is the script's inner function: the booted container and the
// environment name in, the commerce foundation in the database and the
// printed publishable key out. The default export adds only the argument
// parsing and the exit code, so `medusa exec` and this suite run one path.
// Every test starts from the database as Medusa's boot defaults leave it (a
// store, a sales channel and a publishable key, none of them ours yet).

medusaIntegrationTestRunner({
  moduleName: "setup-store",
  testSuite: ({ api, getContainer }) => {
    describe("setup-store", () => {
      let container: MedusaContainer
      let info: jest.SpyInstance

      beforeEach(() => {
        container = getContainer()
        info = jest.spyOn(container.resolve(ContainerRegistrationKeys.LOGGER), "info")
      })

      afterEach(() => {
        info.mockRestore()
      })

      const lastPrinted = () => String(info.mock.calls.at(-1)?.[0])

      it.skip("slice 66: creates the whole store from the business record, and a second run changes nothing", async () => {
        const first = await runSetupStore(container, { appEnv: "test", check: false })
        expect(first.publishableKey).toMatch(/^pk_/)
        expect(first.missing).not.toEqual([])
        expect(lastPrinted()).toBe(`MEDUSA_PUBLISHABLE_KEY=${first.publishableKey}`)

        const before = await snapshot(container)
        const second = await runSetupStore(container, { appEnv: "test", check: false })
        expect(second.publishableKey).toBe(first.publishableKey)
        expect(second.missing).toEqual([])
        expect(await snapshot(container)).toEqual(before)

        const query = container.resolve(ContainerRegistrationKeys.QUERY)

        const { data: stores } = await query.graph({
          entity: "store",
          fields: [
            "name",
            "metadata",
            "default_sales_channel_id",
            "supported_currencies.currency_code",
            "supported_currencies.is_default",
          ],
        })
        expect(stores).toHaveLength(1)
        const [store] = stores
        expect(store.name).toBe("ArtisanKatha")
        expect(store.supported_currencies).toEqual([
          expect.objectContaining({ currency_code: "inr", is_default: true }),
        ])
        expect(store.metadata).toEqual({
          v: 3,
          ordering_paused: false,
          dispatch_holidays: "",
        })

        const { data: channels } = await query.graph({
          entity: "sales_channel",
          fields: ["id", "name", "is_disabled"],
        })
        expect(channels).toEqual([
          expect.objectContaining({
            id: store.default_sales_channel_id,
            name: "ArtisanKatha Storefront",
            is_disabled: false,
          }),
        ])

        const { data: keys } = await query.graph({
          entity: "api_key",
          fields: ["token", "title", "revoked_at", "sales_channels.id"],
          filters: { type: "publishable" },
        })
        expect(keys).toEqual([
          expect.objectContaining({
            token: first.publishableKey,
            title: "ArtisanKatha Storefront",
            revoked_at: null,
            sales_channels: [expect.objectContaining({ id: store.default_sales_channel_id })],
          }),
        ])

        // Online payment through the in-repo Razorpay provider (04 F.1) and
        // cash on delivery through the in-repo `cod` provider (F.2).
        const { data: regions } = await query.graph({
          entity: "region",
          fields: ["id", "name", "currency_code", "countries.iso_2", "payment_providers.id"],
        })
        expect(regions).toEqual([
          expect.objectContaining({
            name: "India",
            currency_code: "inr",
            countries: [expect.objectContaining({ iso_2: "in" })],
          }),
        ])
        expect(
          regions[0]?.payment_providers
            ?.map((provider: { id: string } | null) => provider?.id)
            .sort()
        ).toEqual(["pp_cod_cod", "pp_razorpay_razorpay"])

        // Prices are entered and shown inclusive of GST (03 §2.3). Medusa
        // 2.21.1 reads the region's preference only for a price with a region
        // rule and the currency's for every INR price, which is how the
        // operator and the catalogue enter them, so both are tax-inclusive
        // (ADR-91).
        const { data: preferences } = await query.graph({
          entity: "price_preference",
          fields: ["attribute", "value", "is_tax_inclusive"],
          filters: { attribute: "region_id" },
        })
        expect(preferences).toEqual([
          expect.objectContaining({ value: regions[0].id, is_tax_inclusive: true }),
        ])
        const { data: inr } = await query.graph({
          entity: "price_preference",
          fields: ["attribute", "value", "is_tax_inclusive"],
          filters: { attribute: "currency_code", value: "inr" },
        })
        expect(inr).toEqual([expect.objectContaining({ is_tax_inclusive: true })])

        // GST comes from the store's own provider (04 D.2): a region with no
        // provider at all breaks every cart in it.
        const { data: taxRegions } = await query.graph({
          entity: "tax_region",
          fields: ["country_code", "province_code", "provider_id"],
        })
        expect(taxRegions).toEqual([
          expect.objectContaining({
            country_code: "in",
            province_code: null,
            provider_id: "tp_gst_gst",
          }),
        ])

        const { data: locations } = await query.graph({
          entity: "stock_location",
          fields: [
            "name",
            "address.province",
            "address.country_code",
            "sales_channels.id",
            "fulfillment_providers.id",
            "fulfillment_sets.name",
            "fulfillment_sets.type",
            "fulfillment_sets.service_zones.name",
            "fulfillment_sets.service_zones.geo_zones.type",
            "fulfillment_sets.service_zones.geo_zones.country_code",
          ],
        })
        expect(locations).toEqual([
          expect.objectContaining({
            name: "Studio warehouse (demo address)",
            address: expect.objectContaining({ province: "in-wb", country_code: "in" }),
            sales_channels: [expect.objectContaining({ id: store.default_sales_channel_id })],
            // Medusa refuses a shipping option whose provider the zone's
            // location is not linked to.
            fulfillment_providers: [expect.objectContaining({ id: "shiprocket_shiprocket" })],
            fulfillment_sets: [
              expect.objectContaining({
                name: "India delivery",
                type: "shipping",
                service_zones: [
                  expect.objectContaining({
                    name: "India",
                    geo_zones: [expect.objectContaining({ type: "country", country_code: "in" })],
                  }),
                ],
              }),
            ],
          }),
        ])

        const { data: profiles } = await query.graph({
          entity: "shipping_profile",
          fields: ["name", "type"],
        })
        expect(profiles).toEqual([expect.objectContaining({ type: "default" })])

        // The one delivery option (04 C.3): Shiprocket's `standard`, priced by
        // the provider from the business record, offered in the store and not
        // for returns, the two rules the Store listing filters on.
        const { data: options } = await query.graph({
          entity: "shipping_option",
          fields: [
            "name",
            "price_type",
            "provider_id",
            "data",
            "service_zone.name",
            "shipping_profile.type",
            "rules.attribute",
            "rules.operator",
            "rules.value",
          ],
        })
        expect(options).toEqual([
          expect.objectContaining({
            name: "Standard delivery",
            price_type: "calculated",
            provider_id: "shiprocket_shiprocket",
            data: { id: "standard" },
            service_zone: expect.objectContaining({ name: "India" }),
            shipping_profile: expect.objectContaining({ type: "default" }),
          }),
        ])
        expect(options[0].rules).toHaveLength(2)
        expect(options[0].rules).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              attribute: "enabled_in_store",
              operator: "eq",
              value: "true",
            }),
            expect.objectContaining({ attribute: "is_return", operator: "eq", value: "false" }),
          ])
        )

        const { data: reasons } = await query.graph({
          entity: "return_reason",
          fields: ["value", "label"],
        })
        expect(reasons).toEqual([
          expect.objectContaining({ value: "rto", label: "Returned to origin" }),
        ])
      })

      it.skip("slice 76: in check mode reports what a fresh database is missing without changing it, then reports a set-up store as ready, printing the key each time", async () => {
        const before = await snapshot(container)

        const fresh = await runSetupStore(container, { appEnv: "test", check: true })
        expect(new Set(fresh.missing.map((item) => item.kind))).toEqual(
          new Set([
            "store",
            "sales_channel",
            "publishable_key",
            "region",
            "payment_provider",
            "price_preference",
            "tax_region",
            "warehouse",
            "shipping_profile",
            "fulfillment_set",
            "service_zone",
            "fulfillment_provider",
            "shipping_option",
            "return_reason",
            "pickup_location",
            "admin_role",
          ])
        )
        // Medusa's boot already linked its key to its channel, so even a fresh
        // database ends with the key printed.
        expect(fresh.publishableKey).toMatch(/^pk_/)
        expect(lastPrinted()).toBe(`MEDUSA_PUBLISHABLE_KEY=${fresh.publishableKey}`)
        expect(await snapshot(container)).toEqual(before)

        const { publishableKey } = await runSetupStore(container, { appEnv: "test", check: false })
        expect(publishableKey).toBe(fresh.publishableKey)
        const ready = await runSetupStore(container, { appEnv: "test", check: true })
        expect(ready.missing).toEqual([])
        expect(ready.publishableKey).toBe(publishableKey)
        expect(lastPrinted()).toBe(`MEDUSA_PUBLISHABLE_KEY=${publishableKey}`)

        // With the key revoked, check says so, and the next run creates a new one.
        const { data: keys } = await container
          .resolve(ContainerRegistrationKeys.QUERY)
          .graph({ entity: "api_key", fields: ["id"], filters: { type: "publishable" } })
        await revokeApiKeysWorkflow(container).run({
          input: { selector: { id: keys.map((key) => key.id) }, revoke: { revoked_by: "test" } },
        })
        const revoked = await runSetupStore(container, { appEnv: "test", check: true })
        expect(revoked.missing.map((item) => item.kind)).toEqual(["publishable_key"])
        expect(revoked.publishableKey).toBeUndefined()
        expect(lastPrinted()).toMatch(/^MEDUSA_PUBLISHABLE_KEY: none yet/)

        const replaced = await runSetupStore(container, { appEnv: "test", check: false })
        expect(replaced.publishableKey).toMatch(/^pk_/)
        expect(replaced.publishableKey).not.toBe(publishableKey)
        expect(lastPrinted()).toBe(`MEDUSA_PUBLISHABLE_KEY=${replaced.publishableKey}`)
      })

      it.skip("slice 40: in check mode names the delivery option and the warehouse's link to Shiprocket while either is missing, and a run restores them", async () => {
        await runSetupStore(container, { appEnv: "test", check: false })
        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        const { data: options } = await query.graph({ entity: "shipping_option", fields: ["id"] })
        const { data: locations } = await query.graph({ entity: "stock_location", fields: ["id"] })

        await deleteShippingOptionsWorkflow(container).run({
          input: { ids: options.map((option) => option.id) },
        })
        const withoutOption = await runSetupStore(container, { appEnv: "test", check: true })
        expect(withoutOption.missing).toEqual([
          { kind: "shipping_option", description: expect.stringMatching(/Standard delivery/) },
        ])

        await dismissLinksWorkflow(container).run({
          input: [
            {
              [Modules.STOCK_LOCATION]: { stock_location_id: locations[0].id },
              [Modules.FULFILLMENT]: { fulfillment_provider_id: "shiprocket_shiprocket" },
            },
          ],
        })
        const withoutLink = await runSetupStore(container, { appEnv: "test", check: true })
        expect(withoutLink.missing.map((item) => item.kind)).toEqual([
          "fulfillment_provider",
          "shipping_option",
        ])

        const restored = await runSetupStore(container, { appEnv: "test", check: false })
        expect(restored.missing.map((item) => item.kind)).toEqual([
          "fulfillment_provider",
          "shipping_option",
        ])
        const ready = await runSetupStore(container, { appEnv: "test", check: true })
        expect(ready.missing).toEqual([])
      })

      it.skip("slice 65: in check mode compares the Shiprocket pickup location the shipments name with the warehouse, and names the field that differs", async () => {
        await runSetupStore(container, { appEnv: "test", check: false })
        // The fake's location under the committed record's placeholder
        // nickname is the demo warehouse's address.
        const ready = await runSetupStore(container, { appEnv: "test", check: true })
        expect(ready.missing).toEqual([])
        expect(info).toHaveBeenCalledWith(
          expect.stringMatching(/^ready: Shiprocket pickup location .* matches the warehouse/)
        )

        // The warehouse's PIN moves away from the location's.
        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        const { data: locations } = await query.graph({
          entity: "stock_location",
          fields: [
            "id",
            "address.address_1",
            "address.city",
            "address.province",
            "address.country_code",
          ],
        })
        const { address } = locations[0]!
        await updateStockLocationsWorkflow(container).run({
          input: {
            selector: { id: locations[0]!.id },
            update: {
              address: {
                address_1: address!.address_1,
                city: address!.city,
                province: address!.province,
                country_code: address!.country_code,
                postal_code: "700029",
              },
            },
          },
        })
        const before = await snapshot(container)
        const moved = await runSetupStore(container, { appEnv: "test", check: true })
        expect(moved.missing).toEqual([
          {
            kind: "pickup_location",
            description: expect.stringMatching(
              /Shiprocket pickup location .* has PIN 723155 where the warehouse .* has 700029.*Shiprocket panel/
            ),
          },
        ])
        // A normal run cannot repair it: setup-store never writes to Shiprocket.
        await runSetupStore(container, { appEnv: "test", check: false })
        expect(await snapshot(container)).toEqual(before)
        const still = await runSetupStore(container, { appEnv: "test", check: true })
        // So `--check` keeps failing, and the command exits non-zero, until
        // the two agree.
        expect(still.missing.map((item) => item.kind)).toEqual(["pickup_location"])
      })

      it.skip("slice 76: in check mode names each Admin user who holds no role by id, which no run gives, and passes once every user holds one", async () => {
        await runSetupStore(container, { appEnv: "test", check: false })
        // As Medusa's create-super-admin-role script leaves the users when it
        // ran before the RBAC module loaded: a Super Admin made since, and two
        // users who existed before.
        const { result: users } = await createUsersWorkflow(container).run({
          input: {
            users: [
              { email: "operator@artisankatha.test", roles: [SUPER_ADMIN_ROLE] },
              { email: "packer@artisankatha.test" },
              { email: "cataloguer@artisankatha.test" },
            ],
          },
        })
        const roleless = users.slice(1).map((user) => user.id)

        const check = await runSetupStore(container, { appEnv: "test", check: true })
        expect(check.missing).toHaveLength(2)
        expect(check.missing).toEqual(
          expect.arrayContaining(
            roleless.map((id) => ({
              kind: "user_role",
              description: expect.stringMatching(new RegExp(`^Admin user ${id} holds no role`)),
            }))
          )
        )
        // A run gives no one a role: a person's roles are the operator's to
        // give, so `--check` keeps failing, and the command exits non-zero.
        await runSetupStore(container, { appEnv: "test", check: false })
        const still = await runSetupStore(container, { appEnv: "test", check: true })
        expect(still.missing.map((item) => item.kind)).toEqual(["user_role", "user_role"])

        await createLinksWorkflow(container).run({
          input: roleless.map((user_id) => ({
            [Modules.USER]: { user_id },
            [Modules.RBAC]: { rbac_role_id: SUPER_ADMIN_ROLE },
          })),
        })
        const ready = await runSetupStore(container, { appEnv: "test", check: true })
        expect(ready.missing).toEqual([])
        expect(info).toHaveBeenCalledWith("ready: every Admin user holds a role")
      })

      it.skip("slice 76: makes each Admin role of the roles table with exactly its policies, and in check mode names one changed in Admin or deleted until a run puts it back", async () => {
        const fresh = await runSetupStore(container, { appEnv: "test", check: true })
        expect(fresh.missing).toContainEqual({
          kind: "admin_role",
          description: expect.stringMatching(/^Admin role Cataloguer, holding its 41 policies/),
        })
        expect(await snapshot(container, [["rbac_role", ["id"]]])).toEqual({
          rbac_role: [{ id: SUPER_ADMIN_ROLE }],
        })
        await runSetupStore(container, { appEnv: "test", check: false })

        // Read as the operator reads them in Settings › Roles: a role by its
        // name, and every policy it grants, its parents' included.
        const operator = { headers: await signInOperator(container, api) }
        type Role = { id: string; description: string; policies: { key: string }[] }
        const cataloguer = async (): Promise<Role | undefined> => {
          const { data } = await api.get(
            "/admin/rbac/roles?name=Cataloguer&fields=id,description,policies.key",
            operator
          )
          expect(data.roles.length).toBeLessThanOrEqual(1)
          return data.roles[0]
        }
        const grants = (role: Role | undefined) => role?.policies.map(({ key }) => key).sort()
        const policyId = async (key: string): Promise<string> => {
          const { data } = await api.get(`/admin/rbac/policies?key=${key}&fields=id`, operator)
          return data.policies[0].id
        }
        // @ts-expect-error slice 76: no roles table yet
        const { Cataloguer } = ADMIN_ROLES
        const made = (await cataloguer())!
        expect(made.description).toBe(Cataloguer.description)
        expect(grants(made)).toEqual([...Cataloguer.policies].sort())

        // Deleted in Settings › Roles, it is named and made again. Medusa
        // 2.21.1 deletes only a role that holds no policy (measured: one
        // that holds any answers 404, "You tried to set relationship id"),
        // so its policies are taken away first.
        const { data: held } = await api.get(`/admin/rbac/roles/${made.id}/policies`, operator)
        for (const { policy_id } of held.policies as { policy_id: string }[]) {
          await api.delete(`/admin/rbac/roles/${made.id}/policies/${policy_id}`, operator)
        }
        await api.delete(`/admin/rbac/roles/${made.id}`, operator)
        const deleted = await runSetupStore(container, { appEnv: "test", check: true })
        expect(deleted.missing.map((item) => item.kind)).toEqual(["admin_role"])
        await runSetupStore(container, { appEnv: "test", check: false })
        const role = (await cataloguer())!
        expect(role.id).not.toBe(made.id)
        expect(grants(role)).toEqual(grants(made))

        // A Super Admin gives the role a read of orders, takes away the
        // product change, and rewrites what it is for.
        await api.post(
          `/admin/rbac/roles/${role.id}/policies`,
          { policies: [await policyId("order:read")] },
          operator
        )
        await api.delete(
          `/admin/rbac/roles/${role.id}/policies/${await policyId("product:update")}`,
          operator
        )
        await api.post(`/admin/rbac/roles/${role.id}`, { description: "Anything" }, operator)
        const changed = await runSetupStore(container, { appEnv: "test", check: true })
        expect(changed.missing).toEqual([
          {
            kind: "admin_role",
            description: expect.stringMatching(
              /^Admin role Cataloguer differs from the roles table: it lacks product:update; it holds order:read; it is described "Anything"/
            ),
          },
        ])
        const putBack = await runSetupStore(container, { appEnv: "test", check: false })
        expect(putBack.missing.map((item) => item.kind)).toEqual(["admin_role"])
        const restored = (await cataloguer())!
        expect(restored.id).toBe(role.id)
        expect(restored.description).toBe(Cataloguer.description)
        expect(grants(restored)).toEqual(grants(made))

        // A role that inherits another's policies grants more than its own,
        // as a workflow can make it: the run takes the parent away.
        const { result: parents } = await createRbacRolesWorkflow(container).run({
          input: { roles: [{ name: "Refunds", policy_ids: [await policyId("order:read")] }] },
        })
        await updateRbacRolesWorkflow(container).run({
          // @ts-expect-error slice 76: Medusa 2.23's role update takes no parent_ids; the case changes then
          input: { selector: { id: role.id }, update: { parent_ids: [parents[0]!.id] } },
        })
        expect(grants(await cataloguer())).toContain("order:read")
        const inheriting = await runSetupStore(container, { appEnv: "test", check: true })
        expect(inheriting.missing).toEqual([
          {
            kind: "admin_role",
            description: expect.stringMatching(/it inherits the policies of Refunds/),
          },
        ])
        await runSetupStore(container, { appEnv: "test", check: false })
        expect(grants(await cataloguer())).toEqual(grants(made))

        const ready = await runSetupStore(container, { appEnv: "test", check: true })
        expect(ready.missing).toEqual([])
        const unchanged = await snapshot(container)
        await runSetupStore(container, { appEnv: "test", check: false })
        expect(await snapshot(container)).toEqual(unchanged)
      })

      it.skip("slice 76: refuses, before writing anything, a roles table that gives a role a policy Medusa does not register", async () => {
        // Medusa soft-deletes the policy of a key no code registers any more
        // at every start, so the key reads as one the table names by mistake.
        const rbac = container.resolve(Modules.RBAC)
        const [productRead] = await rbac.listRbacPolicies({ key: "product:read" })
        await rbac.softDeleteRbacPolicies([productRead!.id])
        const before = await snapshot(container)

        for (const check of [true, false]) {
          await expect(runSetupStore(container, { appEnv: "test", check })).rejects.toThrow(
            /^The roles table \(src\/lib\/admin-roles\.ts\) gives Cataloguer product:read, which no policy registers/
          )
        }
        expect(await snapshot(container)).toEqual(before)
      })

      it("in check mode names each payment provider region India does not offer, and a run attaches it and takes Medusa's own off", async () => {
        await runSetupStore(container, { appEnv: "test", check: false })
        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        const { data: regions } = await query.graph({ entity: "region", fields: ["id"] })
        const offered = async () => {
          const { data } = await query.graph({ entity: "region", fields: ["payment_providers.id"] })
          return data[0]?.payment_providers
            ?.map((provider: { id: string } | null) => provider?.id)
            .sort()
        }
        const replaceProviders = (payment_providers: string[]) =>
          updateRegionsWorkflow(container).run({
            input: { selector: { id: regions[0]!.id }, update: { payment_providers } },
          })

        // A store set up before the Razorpay provider existed offers cash on
        // delivery alone (T6.3): the next run adds Razorpay's beside it.
        await replaceProviders(["pp_cod_cod"])
        const before = await snapshot(container)
        const check = await runSetupStore(container, { appEnv: "test", check: true })
        expect(check.missing).toEqual([
          {
            kind: "payment_provider",
            description: expect.stringMatching(/pp_razorpay_razorpay.*India/),
          },
        ])
        expect(await snapshot(container)).toEqual(before)
        const added = await runSetupStore(container, { appEnv: "test", check: false })
        expect(added.missing.map((item) => item.description)).toEqual([
          expect.stringMatching(/pp_razorpay_razorpay/),
        ])
        expect(await offered()).toEqual(["pp_cod_cod", "pp_razorpay_razorpay"])

        // The operator replaced the region's providers in Admin: both are
        // named, and both come back. Medusa's own system provider comes off
        // (ADR 0100, ADR 0108).
        await replaceProviders(["pp_system_default"])
        const both = await runSetupStore(container, { appEnv: "test", check: true })
        expect(both.missing).toEqual([
          {
            kind: "payment_provider",
            description: expect.stringMatching(/pp_razorpay_razorpay.*India/),
          },
          { kind: "payment_provider", description: expect.stringMatching(/pp_cod_cod.*India/) },
          {
            kind: "payment_provider",
            description: expect.stringMatching(/pp_system_default.*off.*India/),
          },
        ])
        const restored = await runSetupStore(container, { appEnv: "test", check: false })
        expect(restored.missing.map((item) => item.kind)).toEqual([
          "payment_provider",
          "payment_provider",
          "payment_provider",
        ])
        expect(await offered()).toEqual(["pp_cod_cod", "pp_razorpay_razorpay"])

        const ready = await runSetupStore(container, { appEnv: "test", check: true })
        expect(ready.missing).toEqual([])
        const unchanged = await snapshot(container)
        await runSetupStore(container, { appEnv: "test", check: false })
        expect(await snapshot(container)).toEqual(unchanged)
      })

      it("repairs what an earlier setup-store left, INR prices read as tax-exclusive and the tax region on Medusa's system provider, and check mode reports both until then", async () => {
        await runSetupStore(container, { appEnv: "test", check: false })
        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        const { data: taxRegions } = await query.graph({ entity: "tax_region", fields: ["id"] })
        const { data: inr } = await query.graph({
          entity: "price_preference",
          fields: ["id"],
          filters: { attribute: "currency_code", value: "inr" },
        })
        // As setup-store left a database before this ticket (ADR-85, ADR-91).
        await updatePricePreferencesWorkflow(container).run({
          input: { selector: { id: inr[0].id }, update: { is_tax_inclusive: false } },
        })
        await updateTaxRegionsWorkflow(container).run({
          input: [{ id: taxRegions[0].id, provider_id: "tp_system" }],
        })

        const earlier = await runSetupStore(container, { appEnv: "test", check: true })
        expect(earlier.missing).toEqual([
          { kind: "price_preference", description: expect.stringMatching(/currency INR/) },
          { kind: "tax_region", description: expect.stringMatching(/tp_gst_gst/) },
        ])

        await runSetupStore(container, { appEnv: "test", check: false })
        const { data: after } = await query.graph({
          entity: "tax_region",
          fields: ["id", "provider_id"],
        })
        expect(after).toEqual([{ id: taxRegions[0].id, provider_id: "tp_gst_gst" }])
        const { data: inrAfter } = await query.graph({
          entity: "price_preference",
          fields: ["id", "is_tax_inclusive"],
          filters: { attribute: "currency_code", value: "inr" },
        })
        expect(inrAfter).toEqual([{ id: inr[0].id, is_tax_inclusive: true }])
      })

      it.skip("slice 47: moves the store switches of version 1 on to version 3, keeping the pause and the holidays, and check mode reports them until then", async () => {
        await runSetupStore(container, { appEnv: "test", check: false })
        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        const { data: stores } = await query.graph({ entity: "store", fields: ["id"] })
        const switches = async () =>
          (await query.graph({ entity: "store", fields: ["metadata"] })).data[0].metadata
        // As setup-store left a store before ADR-141, paused by the operator.
        await updateStoresWorkflow(container).run({
          input: {
            selector: { id: stores[0].id },
            update: {
              metadata: {
                v: 1,
                ordering_paused: true,
                pause_message: "Back after Durga Puja.",
                dispatch_holidays: ["2026-10-20"],
              },
            },
          },
        })

        const earlier = await runSetupStore(container, { appEnv: "test", check: true })
        expect(earlier.missing).toEqual([
          { kind: "store", description: expect.stringMatching(/store switches at version 3/) },
        ])

        await runSetupStore(container, { appEnv: "test", check: false })
        expect(await switches()).toEqual({
          v: 3,
          ordering_paused: true,
          dispatch_holidays: "2026-10-20",
        })
        const after = await runSetupStore(container, { appEnv: "test", check: true })
        expect(after.missing).toEqual([])
      })

      it.skip("slice 47: moves the store switches of version 2 on to version 3, keeping the pause, its date and the holidays as one line the editor edits, and check mode reports them until then", async () => {
        await runSetupStore(container, { appEnv: "test", check: false })
        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        const { data: stores } = await query.graph({ entity: "store", fields: ["id"] })
        const switches = async () =>
          (await query.graph({ entity: "store", fields: ["metadata"] })).data[0].metadata
        // As setup-store left a store before ADR-269, paused by the operator.
        await updateStoresWorkflow(container).run({
          input: {
            selector: { id: stores[0].id },
            update: {
              metadata: {
                v: 2,
                ordering_paused: true,
                paused_until: "2026-11-12",
                dispatch_holidays: ["2026-11-08", "2026-11-09"],
              },
            },
          },
        })

        const earlier = await runSetupStore(container, { appEnv: "test", check: true })
        expect(earlier.missing).toEqual([
          { kind: "store", description: expect.stringMatching(/store switches at version 3/) },
        ])

        await runSetupStore(container, { appEnv: "test", check: false })
        expect(await switches()).toEqual({
          v: 3,
          ordering_paused: true,
          paused_until: "2026-11-12",
          dispatch_holidays: "2026-11-08, 2026-11-09",
        })
        const after = await runSetupStore(container, { appEnv: "test", check: true })
        expect(after.missing).toEqual([])
      })

      it.skip("slice 47: refuses store switches whose date ordering reopens or a dispatch holiday is not a date, naming the field and the holiday, and changes nothing", async () => {
        await runSetupStore(container, { appEnv: "test", check: false })
        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        const { data: stores } = await query.graph({ entity: "store", fields: ["id"] })
        const malformed = [
          {
            metadata: {
              v: 2,
              ordering_paused: true,
              paused_until: "12 October",
              dispatch_holidays: [],
            },
            named: /store switches .* are malformed \(paused_until\)/,
          },
          {
            metadata: {
              v: 3,
              ordering_paused: true,
              paused_until: "2026-11-12",
              dispatch_holidays: "2026-11-08, 9 November",
            },
            named:
              /store switches .* are malformed \(dispatch_holidays: "9 November" is not a YYYY-MM-DD date\)/,
          },
        ]
        for (const { metadata, named } of malformed) {
          await updateStoresWorkflow(container).run({
            input: { selector: { id: stores[0].id }, update: { metadata } },
          })
          const before = await snapshot(container)

          for (const check of [true, false]) {
            await expect(runSetupStore(container, { appEnv: "test", check })).rejects.toThrow(named)
          }
          expect(await snapshot(container)).toEqual(before)
        }
      })

      // Nothing in the delivery structure carries an invented value (the
      // option's price is the provider's, from the business record), so only
      // the warehouse stops a production run.
      it("in production refuses to invent a warehouse address, says what to enter in Admin, and changes nothing", async () => {
        const before = await snapshot(container)

        await expect(
          runSetupStore(container, { appEnv: "production", check: false })
        ).rejects.toThrow(/warehouse.*Admin/s)
        expect(await snapshot(container)).toEqual(before)

        const check = await runSetupStore(container, { appEnv: "production", check: true })
        expect(check.missing).toContainEqual({
          kind: "warehouse",
          description: expect.stringMatching(/no warehouse.*Admin/),
        })
        expect(await snapshot(container)).toEqual(before)

        // A warehouse entered without its full address is refused by field.
        await createStockLocationsWorkflow(container).run({
          input: {
            locations: [
              { name: "Para pickup", address: { address_1: "1 Test Lane", country_code: "in" } },
            ],
          },
        })
        const partial = await snapshot(container)
        await expect(
          runSetupStore(container, { appEnv: "production", check: false })
        ).rejects.toThrow(/postal_code/)
        expect(await snapshot(container)).toEqual(partial)
      })

      it.skip("slice 47: in production, with the warehouse entered in Admin, sets up the rest around it and pauses ordering", async () => {
        await createStockLocationsWorkflow(container).run({
          input: {
            locations: [
              {
                name: "Para pickup",
                address: {
                  address_1: "1 Test Lane",
                  city: "Purulia",
                  province: "in-wb",
                  postal_code: "723155",
                  country_code: "in",
                  phone: "+917477793196",
                },
              },
            ],
          },
        })

        const result = await runSetupStore(container, { appEnv: "production", check: false })
        expect(result.publishableKey).toMatch(/^pk_/)
        expect(result.missing.map((item) => item.description)).not.toContainEqual(
          expect.stringContaining("Studio")
        )

        const before = await snapshot(container)
        const again = await runSetupStore(container, { appEnv: "production", check: false })
        expect(again.missing).toEqual([])
        expect(await snapshot(container)).toEqual(before)

        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        const { data: stores } = await query.graph({
          entity: "store",
          fields: ["name", "metadata"],
        })
        expect(stores[0].name).toBe("ArtisanKatha")
        expect(stores[0].metadata).toEqual({ v: 3, ordering_paused: true, dispatch_holidays: "" })

        const { data: locations } = await query.graph({
          entity: "stock_location",
          fields: [
            "name",
            "fulfillment_providers.id",
            "fulfillment_sets.name",
            "fulfillment_sets.service_zones.name",
            "fulfillment_sets.service_zones.shipping_options.name",
          ],
        })
        expect(locations).toEqual([
          expect.objectContaining({
            name: "Para pickup",
            fulfillment_providers: [expect.objectContaining({ id: "shiprocket_shiprocket" })],
            fulfillment_sets: [
              expect.objectContaining({
                name: "India delivery",
                service_zones: [
                  expect.objectContaining({
                    name: "India",
                    shipping_options: [expect.objectContaining({ name: "Standard delivery" })],
                  }),
                ],
              }),
            ],
          }),
        ])
      })

      // The store's own cases (ADR 0108): slice 26's part of the first two cases, which wait for
      // the slices that add GST, Shiprocket, the switches, the return reason and the roles.
      it("makes the store from the business record, takes Medusa's defaults as its own, and a second run changes nothing", async () => {
        const first = await runSetupStore(container, { appEnv: "test", check: false })
        expect(first.publishableKey).toMatch(/^pk_/)
        expect(lastPrinted()).toBe(`MEDUSA_PUBLISHABLE_KEY=${first.publishableKey}`)

        const before = await snapshot(container)
        const second = await runSetupStore(container, { appEnv: "test", check: false })
        expect(second).toEqual({ publishableKey: first.publishableKey, missing: [] })
        expect(await snapshot(container)).toEqual(before)

        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        const { data: stores } = await query.graph({
          entity: "store",
          fields: ["name", "default_sales_channel_id", "supported_currencies.*"],
        })
        const [store] = stores
        expect(store.name).toBe("ArtisanKatha")
        expect(store.supported_currencies).toEqual([
          expect.objectContaining({ currency_code: "inr", is_default: true }),
        ])
        const channel = expect.objectContaining({ id: store.default_sales_channel_id })
        const { data: channels } = await query.graph({
          entity: "sales_channel",
          fields: ["id", "name"],
        })
        expect(channels).toEqual([
          expect.objectContaining({
            id: store.default_sales_channel_id,
            name: "ArtisanKatha Storefront",
          }),
        ])
        const { data: keys } = await query.graph({
          entity: "api_key",
          fields: ["token", "title", "revoked_at", "sales_channels.id"],
          filters: { type: "publishable" },
        })
        expect(keys).toEqual([
          expect.objectContaining({
            token: first.publishableKey,
            title: "ArtisanKatha Storefront",
            revoked_at: null,
            sales_channels: [channel],
          }),
        ])
        const { data: regions } = await query.graph({
          entity: "region",
          fields: ["name", "currency_code", "countries.iso_2"],
        })
        expect(regions).toEqual([
          expect.objectContaining({
            name: "India",
            currency_code: "inr",
            countries: [expect.objectContaining({ iso_2: "in" })],
          }),
        ])
        const { data: locations } = await query.graph({
          entity: "stock_location",
          fields: ["name", "sales_channels.id", "fulfillment_sets.name"],
        })
        expect(locations).toEqual([
          expect.objectContaining({
            name: "Studio (demo address)",
            sales_channels: [channel],
            fulfillment_sets: [expect.objectContaining({ name: "India delivery" })],
          }),
        ])
        const { data: options } = await query.graph({ entity: "shipping_option", fields: ["name"] })
        expect(options).toEqual([expect.objectContaining({ name: "Standard delivery" })])
      })

      it("in check mode reports what a fresh database is missing without changing it, and a run replaces a revoked key", async () => {
        const before = await snapshot(container)
        const fresh = await runSetupStore(container, { appEnv: "test", check: true })
        expect(new Set(fresh.missing.map((item) => item.kind))).toEqual(
          new Set([
            "store",
            "sales_channel",
            "publishable_key",
            "region",
            "payment_provider",
            "price_preference",
            "tax_region",
            "warehouse",
            "shipping_profile",
            "shipping_option",
          ])
        )
        // Medusa's boot already linked its key to its channel, so a fresh database prints it too.
        expect(fresh.publishableKey).toMatch(/^pk_/)
        expect(lastPrinted()).toBe(`MEDUSA_PUBLISHABLE_KEY=${fresh.publishableKey}`)
        expect(await snapshot(container)).toEqual(before)

        const { publishableKey } = await runSetupStore(container, { appEnv: "test", check: false })
        expect(publishableKey).toBe(fresh.publishableKey)
        const ready = await runSetupStore(container, { appEnv: "test", check: true })
        expect(ready).toEqual({ publishableKey, missing: [] })

        const { data: keys } = await container
          .resolve(ContainerRegistrationKeys.QUERY)
          .graph({ entity: "api_key", fields: ["id"], filters: { type: "publishable" } })
        await revokeApiKeysWorkflow(container).run({
          input: { selector: { id: keys.map((key) => key.id) }, revoke: { revoked_by: "test" } },
        })
        const revoked = await runSetupStore(container, { appEnv: "test", check: true })
        expect(revoked.missing.map((item) => item.kind)).toEqual(["publishable_key"])
        expect(revoked.publishableKey).toBeUndefined()
        expect(lastPrinted()).toMatch(/^MEDUSA_PUBLISHABLE_KEY: none yet/)

        const replaced = await runSetupStore(container, { appEnv: "test", check: false })
        expect(replaced.publishableKey).toMatch(/^pk_/)
        expect(replaced.publishableKey).not.toBe(publishableKey)
        expect(lastPrinted()).toBe(`MEDUSA_PUBLISHABLE_KEY=${replaced.publishableKey}`)

        // A key the operator renamed in Admin is still the storefront's key.
        await updateApiKeysWorkflow(container).run({
          input: { selector: { token: replaced.publishableKey }, update: { title: "Shop front" } },
        })
        const renamed = await runSetupStore(container, { appEnv: "test", check: false })
        expect(renamed).toEqual({ publishableKey: replaced.publishableKey, missing: [] })
      })
    })
  },
})
