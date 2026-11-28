import { Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { setupStore } from "../../src/scripts/setup-store"
import { snapshot } from "../helpers/snapshot"

jest.setTimeout(60 * 1000)

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    /** The regions that a shopper's browser gets from the Store API. */
    async function readRegions(publishableKey: string) {
      const { data } = await api.get("/store/regions", {
        headers: { "x-publishable-api-key": publishableKey },
      })
      return data.regions
    }

    describe("setup-store", () => {
      it("sets the store up to sell in India, in rupees", async () => {
        const { publishableKey } = await setupStore(getContainer())

        const regions = await readRegions(publishableKey)

        expect(regions).toHaveLength(1)
        expect(regions[0]).toMatchObject({ name: "India", currency_code: "inr" })
        expect(regions[0].countries).toMatchObject([{ iso_2: "in" }])
      })

      it("names the store and gives it one currency, the rupee", async () => {
        await setupStore(getContainer())

        const [store] = await getContainer()
          .resolve(Modules.STORE)
          .listStores({}, { relations: ["supported_currencies"] })

        expect(store.name).toBe("ArtisanKatha")
        expect(store.supported_currencies).toMatchObject([
          { currency_code: "inr", is_default: true },
        ])
      })

      it("changes nothing on a second run", async () => {
        await setupStore(getContainer())
        const before = await snapshot(getContainer())

        await setupStore(getContainer())

        expect(await snapshot(getContainer())).toEqual(before)
      })
    })
  },
})
