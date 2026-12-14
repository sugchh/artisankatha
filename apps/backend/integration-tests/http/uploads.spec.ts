import { readFile, readdir } from "node:fs/promises"
import path from "node:path"

import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import sharp from "sharp"

import { GPS, HEIC, image, jpeg } from "../../src/lib/__tests__/photos"
import { HEIC_REFUSAL, hasGpsTags } from "../../src/lib/media-validation"
import { signInOperator } from "../helpers/admin"

jest.setTimeout(180_000)

// The upload route (04 F.4, D.3; T2.6): Medusa's own POST /admin/uploads with
// the one middleware this project puts on a native Admin route, running after
// Medusa's multer has parsed the files and before its handler stores them
// through the file provider (the local one here, writing under this
// workspace's static directory). A phone photo's GPS tags never reach the
// stored file; a HEIC is refused with the iPhone message and nothing is
// stored; a caller without the dashboard's token is refused by Medusa's own
// Admin authentication.

type StoredFile = { id: string; url: string }

medusaIntegrationTestRunner({
  moduleName: "uploads",
  testSuite: ({ api, getContainer }) => {
    describe("POST /admin/uploads", () => {
      let operator: { headers: Record<string, string> }
      const uploadDir = path.join(process.cwd(), "static")
      const stored = () => readdir(uploadDir).catch(() => [] as string[])
      const upload = (name: string, type: string, bytes: Buffer, config: object = operator) => {
        const form = new FormData()
        form.append("files", new Blob([Uint8Array.from(bytes)], { type }), name)
        return api.post("/admin/uploads", form, { ...config, validateStatus: () => true })
      }

      beforeAll(async () => {
        operator = { headers: await signInOperator(getContainer(), api) }
      })

      it("refuses a caller that is not signed in to Admin", async () => {
        expect((await upload("saree.jpg", "image/jpeg", await jpeg(), {})).status).toBe(401)
      })

      it("stores a GPS-tagged JPEG without its GPS tags, upright, as a JPEG", async () => {
        const photo = await image()
          .jpeg()
          .withMetadata({ orientation: 6 })
          .withExif({ IFD0: { Make: "Test phone" }, IFD3: GPS })
          .toBuffer()
        const before = await sharp(photo).metadata()
        expect(hasGpsTags(before.exif!)).toBe(true)
        expect(before.orientation).toBe(6)

        const { status, data } = await upload("kantha-saree-1.jpg", "image/jpeg", photo)

        expect(status).toBe(200)
        const [file] = (data as { files: StoredFile[] }).files
        expect(file!.url).toMatch(/\/static\/\d+-kantha-saree-1\.jpg$/)
        const bytes = await readFile(path.join(uploadDir, file!.id))
        const after = await sharp(bytes).metadata()
        expect(after.format).toBe("jpeg")
        expect(after.exif).toBeUndefined()
        expect(after.orientation).toBeUndefined()
        // The orientation was applied to the pixels, not kept as a tag.
        expect([after.width, after.height]).toEqual([2, 4])
      })

      it("refuses a HEIC with the iPhone message, and stores nothing", async () => {
        const filesBefore = await stored()

        const { status, data } = await upload("IMG_0001.heic", "image/heic", HEIC)

        expect(status).toBe(400)
        expect((data as { message: string }).message).toContain(HEIC_REFUSAL)
        expect(await stored()).toEqual(filesBefore)
      })
    })
  },
})
