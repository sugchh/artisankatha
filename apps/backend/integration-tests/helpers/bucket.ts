import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { buffer } from "node:stream/consumers"

// A stand-in for the bucket that holds the store's photographs (ADR 0115), in the suite's own
// process: the S3 API that Medusa's provider calls, and the bucket's public address, which gives any
// file in it to anybody. It answers as Amazon's S3 API reference has it: PutObject 200 with an ETag,
// GetObject the file or a 404 that says NoSuchKey, DeleteObjects 200 with a DeleteResult, and
// DeleteObject 204. It reads no signature, but refuses a call to the API that carries none, as R2 does.
//
// Importing this file gives R2's seven settings the stand-in's values and takes setup.js's
// FILE_STORAGE away, so a suite imports it first: the settings are read once, as the first of the
// store's own files needs one.

const BUCKET = "photographs"
const kept = new Map<string, Readonly<{ type: string; bytes: Buffer }>>()

const server = createServer(async (req, res) => {
  const { pathname, searchParams } = new URL(req.url!, "http://bucket")
  const [, place, ...rest] = pathname.split("/")
  const key = rest.map(decodeURIComponent).join("/")
  const answer = (status: number, body: string | Buffer = "", headers = {}) =>
    void res.writeHead(status, headers).end(body)
  const file = kept.get(key)
  const give = () =>
    file
      ? answer(200, file.bytes, { "content-type": file.type })
      : answer(404, "<Error><Code>NoSuchKey</Code></Error>", { "content-type": "application/xml" })

  if (place === "public" && req.method === "GET") return give()
  const signed = req.headers.authorization ?? searchParams.get("X-Amz-Signature")
  if (place !== BUCKET || !signed) {
    return answer(400, "<Error><Code>InvalidArgument</Code></Error>")
  }
  const body = await buffer(req)
  if (req.method === "GET") return give()
  if (req.method === "PUT") {
    kept.set(key, { type: req.headers["content-type"] ?? "", bytes: body })
    return answer(200, "", { etag: '"made-up"' })
  }
  if (req.method === "DELETE") {
    kept.delete(key)
    return answer(204)
  }
  for (const [, named] of body.toString().matchAll(/<Key>(.*?)<\/Key>/g)) kept.delete(named!)
  answer(200, "<DeleteResult/>", { "content-type": "application/xml" })
})
// With no host to look up, the port is there at once.
server.listen(0)
server.unref()

const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
delete process.env.FILE_STORAGE
Object.assign(process.env, {
  S3_ENDPOINT: origin,
  S3_BUCKET: BUCKET,
  S3_ACCESS_KEY_ID: "made-up-access-key",
  S3_SECRET_ACCESS_KEY: "not-a-real-secret-access-key",
  S3_FILE_URL: `${origin}/public`,
  S3_REGION: "auto",
  S3_PREFIX: "pieces",
})

/** The bucket's public address, which each photograph's own starts with. */
export const PUBLIC_ADDRESS = `${origin}/public/`

/** The names of the files that the bucket holds. */
export const inTheBucket = (): string[] => [...kept.keys()]
