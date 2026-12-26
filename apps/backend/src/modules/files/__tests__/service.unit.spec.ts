import { existsSync } from "node:fs"
import path from "node:path"

import type { Logger } from "@medusajs/framework/types"

import StoreFileProvider from "../service"

// Where a store with no bucket keeps a file (ADR 0214): a photograph in the folder that Medusa serves,
// and any other in the backend's own. exports.spec.ts has the store with a bucket.

const provider = new StoreFileProvider({ logger: {} as Logger }, {})
const holds = (folder: string, key: string) => existsSync(path.join(process.cwd(), folder, key))

describe("the store's files without a bucket", () => {
  const made: string[] = []
  const list = { filename: "pieces.json", mimeType: "application/json", content: "{}" }
  const upload = async (file: Parameters<typeof provider.upload>[0]) => {
    const stored = await provider.upload(file)
    made.push(stored.key)
    return stored
  }
  afterAll(() => provider.delete(made.map((fileKey) => ({ fileKey }))))

  it("serves a photograph to anybody", async () => {
    const { key, url } = await upload({ ...list, filename: "saree.webp", access: "public" })

    expect(url).toBe(`http://localhost:9000/static/${key}`)
    expect(holds("static", key)).toBe(true)
  })

  it.each([undefined, "private" as const])(
    "keeps a file whose access is %s where nothing serves it, and links Admin's route",
    async (access) => {
      const { key, url } = await upload({ ...list, ...(access && { access }) })

      expect(url).toBe(`/admin/private-files/${key}`)
      expect(await provider.getPresignedDownloadUrl({ fileKey: key })).toBe(url)
      expect(holds("static", key)).toBe(false)
      expect(holds("private", key)).toBe(true)
    }
  )
})
