// First, since it sets R2's settings, which the store's own files read as they load.
import { PUBLIC_ADDRESS, inTheBucket } from "../helpers/bucket"

import { readdir } from "node:fs/promises"
import path from "node:path"

import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { jpeg } from "../../src/lib/__tests__/photos"
import { overrideClock } from "../../src/lib/clock"
import { removeOldPrivateFiles } from "../../src/lib/private-files"
import { setupStore } from "../../src/scripts/setup-store"
import { signInOperator } from "../helpers/admin"
import { catalogFixture, createPiece } from "../helpers/catalog"
import { eventually } from "../helpers/ses"
import { accountHolder } from "../helpers/shopper"

jest.setTimeout(180_000)

// What Admin exports is for Admin alone (ADR 0214), on a store whose photographs are kept in a bucket
// that anybody can read, as production's are. The bucket is a stand-in in this process
// (helpers/bucket.ts). Each export runs as Admin's page asks for it, and its file is read as Admin's
// notice links it.

const MINUTE_MS = 60_000
const FOLDER = path.join(process.cwd(), "private")
const SHOPPER = "asha@example.com"

type Notice = Readonly<{ data: { file?: { filename: string; url: string } } }>

medusaIntegrationTestRunner({
  moduleName: "exports",
  testSuite: ({ api, getContainer }) => {
    let container: MedusaContainer
    let operator: Record<string, string>
    let shoppers: Record<string, string>

    let restoreClock = () => {}
    /** Has the store's clock read as many minutes later. */
    const minutesPass = (minutes: number) => {
      const moved = () => new Date(Date.now() + minutes * MINUTE_MS)
      restoreClock = overrideClock(moved)
    }

    const get = (path: string, headers: Record<string, string> = {}) =>
      api.get(path, {
        headers,
        validateStatus: () => true,
        transformResponse: (body: string) => body,
      })

    /** Exports from Admin, and answers the file as Admin's newest notice has it. */
    async function exported(path: string) {
      const notices = async (): Promise<Notice[]> =>
        (await api.get("/admin/notifications?channel=feed", { headers: operator })).data
          .notifications
      const before = (await notices()).length
      const { status } = await api.post(path, {}, { headers: operator })
      expect(status).toBe(202)
      await eventually(async () => (await notices()).length > before, 30_000)
      const { file } = (await notices())[0]!.data
      if (!file) throw new Error("the export's notice has no file")
      return file
    }

    beforeAll(async () => {
      container = getContainer()
      operator = await signInOperator(container, api)
      const { publishableKey } = await setupStore(container)
      await createPiece(container, await catalogFixture(container), {
        title: "Sky Blue Floral Diary",
        handle: "sky-blue-floral-diary",
        price: 450,
        sku: "DIA-SKY",
      })
      await container.resolve(Modules.ORDER).createOrders({
        currency_code: "inr",
        email: "shopper@example.com",
        shipping_address: { first_name: "Asha", city: "Santiniketan" },
      })
      shoppers = await accountHolder(
        api,
        { "x-publishable-api-key": String(publishableKey) },
        SHOPPER
      )
    })

    afterEach(() => restoreClock())

    it.each([
      ["orders", "/admin/orders/export", "Santiniketan"],
      ["products", "/admin/products/export", "Sky Blue Floral Diary"],
      ["customers", "/admin/customers/export", SHOPPER],
      ["what is in stock", "/admin/inventory-items/export", "Studio (demo address)"],
    ])(
      "gives an export of %s to a signed-in operator alone, and never to the photographs' bucket",
      async (_, path, words) => {
        const { url } = await exported(path)

        expect(inTheBucket()).toEqual([])
        expect((await get(url)).status).toBe(401)
        expect((await get(url, shoppers)).status).toBe(401)
        const { status, data } = await get(url, operator)
        expect(status).toBe(200)
        expect(data).toContain(words)
      }
    )

    it("gives the file as one to save, under the notice's name, and lets no cache keep it", async () => {
      const { filename, url } = await exported("/admin/orders/export")

      const { headers } = await get(url, operator)

      expect(headers).toMatchObject({
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename=${filename}`,
        "cache-control": "no-store",
      })
    })

    it("has the file for an hour, and then neither gives it nor keeps it", async () => {
      const { filename, url } = await exported("/admin/orders/export")
      const onTheDisk = async () =>
        (await readdir(FOLDER)).filter((name) => name.endsWith(filename)).length

      minutesPass(59)
      await removeOldPrivateFiles()
      expect((await get(url, operator)).status).toBe(200)

      minutesPass(61)
      const { status, data } = await get(url, operator)
      expect([status, JSON.parse(data).message]).toEqual([
        404,
        "Admin has this file no more: it keeps one for an hour. Export again, and download the new one.",
      ])
      expect(await onTheDisk()).toBe(1)
      await removeOldPrivateFiles()
      expect(await onTheDisk()).toBe(0)
    })

    it.each([
      "..%2F.env.example",
      "private-1-..%2F..%2F.env.example",
      "private-1-a%00.csv",
      "a.csv",
    ])("answers 404 for %s, which names no file of Admin's", async (key) => {
      expect((await get(`/admin/private-files/${key}`, operator)).status).toBe(404)
    })

    it("has no such file once Medusa's own route has deleted it", async () => {
      const { url } = await exported("/admin/products/export")

      await api.delete(url.replace("private-files", "uploads"), { headers: operator })

      expect((await get(url, operator)).status).toBe(404)
    })

    it("keeps what an import of pieces writes out of the bucket too, and deletes it at the end", async () => {
      const { filename, url } = await exported("/admin/products/export")
      const ofTheImport = async () =>
        (await readdir(FOLDER)).filter((name) => name.includes(filename) && name.endsWith(".json"))
      const about = {
        ...{ file_key: url.split("/").at(-1), originalname: filename },
        ...{ extension: "csv", size: 1, mime_type: "text/csv" },
      }

      const { data } = await api.post("/admin/products/imports", about, { headers: operator })
      expect(data.summary).toEqual({ toCreate: 0, toUpdate: 1 })
      expect(await ofTheImport()).toHaveLength(1)
      const confirm = `/admin/products/imports/${data.transaction_id}/confirm`
      await api.post(confirm, {}, { headers: operator })

      await eventually(async () => (await ofTheImport()).length === 0, 30_000)
      expect(inTheBucket()).toEqual([])
    })

    it("gives a browser an address in the bucket for a photograph alone", async () => {
      const addressFor = async (body: object) =>
        (await api.post("/admin/uploads/presigned-urls", body, { headers: operator })).data.url
      const list = { originalname: "pieces.csv", mime_type: "text/csv", size: 1 }
      const photograph = { originalname: "saree.webp", mime_type: "image/webp", size: 1 }

      expect(await addressFor(list)).toBe("/admin/uploads")
      expect(await addressFor({ ...photograph, access: "public" })).toContain("X-Amz-Signature")
    })

    it("keeps a photograph in the bucket, at its public address, until it is deleted", async () => {
      const form = new FormData()
      const bytes = await jpeg()
      form.append("files", new Blob([Uint8Array.from(bytes)], { type: "image/jpeg" }), "saree.jpg")

      const { data } = await api.post("/admin/uploads", form, { headers: operator })

      const [{ id, url }] = data.files
      expect(id).toMatch(/^pieces\/saree-[0-9A-Z]{26}\.jpg$/)
      expect(inTheBucket()).toEqual([id])
      expect(url).toBe(PUBLIC_ADDRESS + id)
      const seen = await fetch(url)
      expect([seen.status, seen.headers.get("content-type")]).toEqual([200, "image/jpeg"])

      await api.delete(`/admin/uploads/${encodeURIComponent(id)}`, { headers: operator })
      expect(inTheBucket()).toEqual([])
      expect((await fetch(url)).status).toBe(404)
    })
  },
})
