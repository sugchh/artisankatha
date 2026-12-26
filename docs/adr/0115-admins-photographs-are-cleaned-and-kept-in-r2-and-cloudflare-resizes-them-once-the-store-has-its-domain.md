---
status: accepted
---

# Admin's photographs are cleaned and kept in R2, and Cloudflare resizes them once the store has its domain

Slice 33 in round 3. Until now Admin's uploads went into the backend's own `static` folder as they arrived. A phone's photograph taken in a maker's home carries the place it was taken (GPS) and the phone's details, which anyone who saves the file can read. The old store cleans every upload with sharp before Medusa keeps it, keeps photographs in a Cloudflare R2 bucket, and resizes them at Cloudflare's edge on its own domain. This store brings all three, shaped by the owner's answers of 14 December 2026: a new Cloudflare account of its own for development, no domain until the day the new store replaces the old one on the old store's domain and hosting, and development only until then.

## The upload

- `lib/media-validation.ts` is the one middleware on Medusa's own `POST /admin/uploads`. It runs after Medusa has read the files into memory, and before Medusa's handler stores them.
- A file is checked by its bytes: JPEG, PNG or WebP, with a MIME type and an ending to match. A HEIC is refused with the old store's words for an iPhone, and an AVIF too, both by the brands at the file's start and never decoded. A file larger than 10 MB, a side over 8,000 px or more than 40 megapixels is refused from its header, before a pixel is decoded, and so is a batch of more than 12 files or 50 MB (`lib/upload-limits.ts`).
- Each file is written again with sharp 0.35.6 in its own format: upright by its EXIF orientation, in sRGB, with no EXIF, XMP, IPTC or colour profile. A copy that still carries GPS is refused. One bad file refuses the whole batch, and Admin shows the sentence.
- Medusa puts a file's name into its public address, so a kept file goes by its name in lowercase words parted by hyphens, with its format's ending (`keptName`): no folder, dot pair, space or right-to-left mark reaches the address, and a name with no letters or digits becomes `photo`. The old store kept the name as sent. The name the operator gives a file is still part of its address, so a file is best named after the piece.
- Admin's upload box takes the same 10 MB (`admin.maxUploadFileSize`): Medusa's default of 1 MB is smaller than a phone's photograph.
- sharp was already in the tree through Next.js, at the same version, so naming it in the backend downloads nothing.

## Where photographs are kept

- With R2's seven settings in the backend's `.env` (`S3_*`: the S3 API address, the bucket, a token's two keys, the public address, the region `auto`, a folder), Medusa's S3 provider writes each upload to the bucket. Without them Medusa keeps its default, the `static` folder: GitHub's check and the tests have no keys. Part of the seven is refused at start.
- No test writes to a real bucket. `FILE_STORAGE=local` keeps photographs in the `static` folder whatever the seven say, and both kinds of test set it: the backend's tests in their setup, and the browser tests' backend, whose seed would otherwise send 182 photographs to the bucket at every run. A blank value wouldn't do: Medusa's `loadEnv` fills a blank value from `.env`.
- Production keeps every photograph in R2, served from the store's own domain: all seven are required there, the two addresses must be https on a public host, r2.dev is refused, and so is `FILE_STORAGE=local`.
- R2 refuses the ACL header and takes a CRC32 checksum for a multipart upload only (its S3 API page), so the provider sends no ACL and a checksum only where an operation needs one. Every file's address carries a new id from Medusa, so it is sent with a year's `immutable` cache.
- `S3_PREFIX` names a folder: the provider puts the prefix right before the file's name, so the config adds the slash. The old store's `store` made names like `storekantha-…`.
- Until the store has its domain, the bucket is public through its r2.dev address, which Cloudflare limits and calls development only. A photograph saved before R2 stays in `static`, and Medusa serves `/static` whatever the provider, so the owner's pieces keep their photographs.

## Resizing

- `NEXT_PUBLIC_MEDIA_URL` takes several addresses parted by commas (`lib/media.ts`): on the owner's Mac, `http://localhost:9000,https://pub-<id>.r2.dev`. The security policy names each origin, and in production each must be https on a public host.
- A build picks one resizer, since Next.js answers 404 at its own once a custom loader is set (`imageConfig` in `lib/media.ts`, which `next.config.ts` calls). When every address is https on a public host and none is on r2.dev, `lib/image-loader.ts` sends each photograph to Cloudflare's `/cdn-cgi/image/` on the site's own zone, at five widths and quality 75: a catalogue of a few hundred photographs stays inside the free 5,000 resizings a month, since format and quality don't count. Every other build, the owner's Mac and GitHub's, keeps Next.js's resizer, with `/static/**` allowed on a local name and the whole of any other address.
- An r2.dev address never counts: no zone of the store's serves it. That case is the store's own; the old store's media test has the rest. The rule reads the addresses alone, not the site's domain, as the old store's does; checking each address against the site's domain waits for the day it first runs.
- On 14 December the owner first chose to resize each photograph by its address, R2's through Cloudflare. With no domain, no photograph on the Mac reaches a zone, so the old store's one switch for the whole build does the same, and the old tests pass whole.
- The old store gave Next.js's resizer the five widths too. This store keeps Next.js's own widths there until the switch first runs, so the speed budgets go on measuring the files they measured.

## Old Issue 340

Admin gave no sign while photographs uploaded. Medusa's dashboard 2.23.1 fixed it in a piece's Media editor: Save waits for the upload, a refusal shows its sentence, and nothing is saved. Its Create form still waits without a sign and, when the backend refuses a photograph, creates the piece without its photographs. By the owner's choice the store patches nothing: an issue goes to Medusa, and photographs are added on a piece's page, in its Media editor.

## Tests

- Brought whole: the old `media-validation.unit.spec.ts` with its `photos.ts`, `http/uploads.spec.ts`, `image-loader.test.ts` and `media.test.ts`. The cases that waited for slice 33 run: the backend's blank R2 values, two of the storefront's settings, the policy for a Mac with uploads on R2, the social card's edge address, and Admin's journey with a phone-sized photograph.
- The store's own: R2's seven values taken whole and part of them refused, `FILE_STORAGE=local` keeping photographs local, production's rules for R2, the kept name, r2.dev not counted, and `imageConfig` for a Mac, a build with no local name, and a build behind Cloudflare.

## Consequences

- On the day the new store takes the old store's place, the bucket gets a custom domain on the store's zone and the zone turns its transformations on, with its sources left to the zone's own names, so no stranger can spend its 5,000 resizings on another site's pictures. The build then resizes at the edge with no change to the code. Its speed budgets are measured again that day.
- Under the edge loader a thumbnail asks for the smallest of the five widths, 480 px, where Next.js asks for 64 or 128. That waits for the same day.
- The `static` folder's photographs stay on the Mac. Lesson 108 remakes the seed, whose photographs then go where the provider keeps them.
- Left for an Issue, from the reviews: Medusa's presigned upload route skips the middleware once R2 is on (since ADR 0214 for a public file alone, and what Admin exports is kept on the backend); Admin's product import sends its CSV to the upload route, which refuses it; sharp could be held to the three formats' loaders and a time limit; the request's size waits for round 4's proxy; and the backend's comma lists and all-or-none groups could share one helper.
