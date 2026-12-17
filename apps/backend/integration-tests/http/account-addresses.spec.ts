import { OrderViewResponse, STORE_FIELDS } from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { setupStore } from "../../src/scripts/setup-store"
import { catalogFixture, createPiece } from "../helpers/catalog"
import { missingPaths } from "../helpers/fields"
import { reachGoogleFake, signInWithGoogle, type GoogleFake } from "../helpers/google"
import { orderPlacer, type OrderPlacer } from "../helpers/orders"
import { standInShiprocket } from "../helpers/shiprocket"

jest.setTimeout(600_000)

// An account's saved addresses (ADR 0136), on Medusa's own customer address routes, which the
// Addresses page and the signed-in checkout call with the address the shared schema parsed, whole,
// as the store takes an address alone (ADR 0099): every STORE_FIELDS.customers path comes back,
// the landmark in the versioned metadata among them; making an address the default leaves the
// account one default; another account's address is 404 to read, change or delete; and an order
// placed with a saved address's fields, copied into the cart as the checkout copies them, keeps
// the address it went to after the saved address is changed and deleted.

type Api = Readonly<{
  get: (path: string, config?: object) => Promise<{ status: number; data: any }>
  post: (path: string, body?: unknown, config?: object) => Promise<{ status: number; data: any }>
  delete: (path: string, config?: object) => Promise<{ status: number; data: any }>
}>

const KOLKATA = "700029"

// The address the order helper delivers to, as the Addresses page saves it.
const LAKE_ROAD = {
  first_name: "Asha",
  last_name: "Sen",
  phone: "+919876543210",
  address_1: "12 Lake Road",
  address_2: "Southern Avenue",
  city: "Kolkata",
  province: "in-wb",
  postal_code: KOLKATA,
  country_code: "in",
  metadata: { v: 1, landmark: "Near Lake Kalibari" },
}

// An order asks Shiprocket about its delivery PIN code: the stand-in answers in the process.
standInShiprocket()

medusaIntegrationTestRunner({
  moduleName: "account-addresses",
  testSuite: ({ api, getContainer }: { api: Api; getContainer: () => MedusaContainer }) => {
    describe("an account's saved addresses", () => {
      let container: MedusaContainer
      let headers: Record<string, string>
      let placedCod: OrderPlacer["placedCod"]
      let google: GoogleFake

      const as = (owner: Record<string, string>) => ({
        headers: { ...headers, ...owner },
        validateStatus: () => true,
      })
      const account = async (owner: Record<string, string>) =>
        (await api.get(`/store/customers/me?fields=${STORE_FIELDS.customers.join(",")}`, as(owner)))
          .data.customer
      const save = async (owner: Record<string, string>, body: object) =>
        api.post("/store/customers/me/addresses?fields=id", body, as(owner))

      beforeAll(async () => {
        container = getContainer()
        google = reachGoogleFake()
        const { publishableKey } = await setupStore(container)
        headers = { "x-publishable-api-key": String(publishableKey) }
        const { data: regions } = await container
          .resolve(ContainerRegistrationKeys.QUERY)
          .graph({ entity: "region", fields: ["id"] })
        ;({ placedCod } = orderPlacer({ api, headers, regionId: regions[0]!.id }))
      })

      afterAll(() => {
        google.restore()
      })

      it("answers every listed customer path, the address's landmark and default among them", async () => {
        const asha = await signInWithGoogle(api, headers)
        expect((await save(asha, { ...LAKE_ROAD, is_default_shipping: true })).status).toBe(200)

        const customer = await account(asha)
        expect(missingPaths(customer, STORE_FIELDS.customers)).toEqual([])
        expect(customer.addresses[0]).toMatchObject({
          postal_code: KOLKATA,
          metadata: { v: 1, landmark: "Near Lake Kalibari" },
          is_default_shipping: true,
        })
      })

      it("keeps one default: making another address the default unsets the first", async () => {
        const asha = await signInWithGoogle(api, headers)
        await save(asha, { ...LAKE_ROAD, is_default_shipping: true })
        const station = { ...LAKE_ROAD, address_1: "House 22, Station Road" }
        await save(asha, station)
        const second = (await account(asha)).addresses.find(
          (address: { is_default_shipping: boolean }) => !address.is_default_shipping
        )

        const made = await api.post(
          `/store/customers/me/addresses/${second.id}?fields=id`,
          { ...station, is_default_shipping: true },
          as(asha)
        )
        expect(made.status).toBe(200)

        const defaults = (await account(asha)).addresses
          .filter((address: { is_default_shipping: boolean }) => address.is_default_shipping)
          .map((address: { id: string }) => address.id)
        expect(defaults).toEqual([second.id])
      })

      it("answers 404 for another account's address, and leaves it as it was", async () => {
        const asha = await signInWithGoogle(api, headers)
        const ravi = await signInWithGoogle(api, headers)
        await save(asha, LAKE_ROAD)
        const [address] = (await account(asha)).addresses

        const path = `/store/customers/me/addresses/${address.id}`
        expect((await api.get(path, as(ravi))).status).toBe(404)
        const elsewhere = { ...LAKE_ROAD, address_1: "Elsewhere" }
        expect((await api.post(path, elsewhere, as(ravi))).status).toBe(404)
        expect((await api.delete(path, as(ravi))).status).toBe(404)
        expect((await account(asha)).addresses).toEqual([
          expect.objectContaining({ id: address.id, address_1: "12 Lake Road" }),
        ])
      })

      it("leaves an order with the address it went to when the saved address changes and goes", async () => {
        const asha = await signInWithGoogle(api, headers)
        await save(asha, { ...LAKE_ROAD, is_default_shipping: true })
        const [address] = (await account(asha)).addresses
        const fixture = await catalogFixture(container)
        const piece = await createPiece(container, fixture, {
          handle: "account-addresses-basket",
          title: "Sabai grass basket",
          sku: "SABAI-BAS-001",
          price: 950,
          stocked: 5,
        })
        const orderId = await placedCod([{ piece }], KOLKATA, asha)

        const path = `/store/customers/me/addresses/${address.id}`
        const changed = { ...LAKE_ROAD, address_1: "House 23" }
        expect((await api.post(path, changed, as(asha))).status).toBe(200)
        expect((await api.delete(path, as(asha))).status).toBe(200)

        const view = await api.get(`/store/customers/me/orders/${orderId}`, as(asha))
        expect(view.status).toBe(200)
        expect(JSON.stringify(OrderViewResponse.parse(view.data))).toContain("12 Lake Road")
        expect((await account(asha)).addresses).toEqual([])
      })
    })
  },
})
