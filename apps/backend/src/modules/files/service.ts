import { mkdir } from "node:fs/promises"
import path from "node:path"

import type { FileTypes, Logger, S3FileServiceOptions } from "@medusajs/framework/types"
import { AbstractFileProviderService } from "@medusajs/framework/utils"
import { LocalFileService } from "@medusajs/medusa/file-local"
import fileS3 from "@medusajs/medusa/file-s3"

import { PRIVATE_FOLDER, assertKept, isPrivateFile, privateFileLink } from "../../lib/private-files"

// Where the store keeps a file (ADR 0214). A photograph is public, and goes where it always went: to
// R2 when its settings are set, otherwise to the backend's `static` folder (ADR 0115). Medusa says so
// of a photograph alone. Any other file it writes, such as an export, is private, and never leaves the
// backend: R2 keeps every file of a bucket open to anybody or none. Medusa takes one provider of files,
// so this one has both, and tells a private file by its key.

type Container = Readonly<{ logger: Logger }>
export type FileOptions = Readonly<{ s3?: S3FileServiceOptions }>
type Provider = Required<FileTypes.IFileProvider>

const S3FileProvider = fileS3.services[0] as new (
  container: Container,
  options: S3FileServiceOptions
) => Provider

export default class StoreFileProvider extends AbstractFileProviderService implements Provider {
  static identifier = "store-files"

  private readonly photographs: Provider
  private readonly privateFiles: Provider

  constructor(container: Container, { s3 }: FileOptions) {
    super()
    this.photographs = s3 ? new S3FileProvider(container, s3) : new LocalFileService(container, {})
    this.privateFiles = new LocalFileService(container, {
      upload_dir: PRIVATE_FOLDER,
      private_upload_dir: PRIVATE_FOLDER,
    })
  }

  async upload(file: FileTypes.ProviderUploadFileDTO) {
    if (file.access === "public") return this.photographs.upload(file)
    const { key } = await this.privateFiles.upload(await inTheFolder(file))
    return { key, url: privateFileLink(key) }
  }

  async getUploadStream(file: FileTypes.ProviderUploadStreamDTO) {
    if (file.access === "public") return this.photographs.getUploadStream(file)
    const stream = await this.privateFiles.getUploadStream(await inTheFolder(file))
    const url = privateFileLink(stream.fileKey)
    return { ...stream, url, promise: stream.promise.then(({ key }) => ({ key, url })) }
  }

  /** What a browser may send a file to by itself: a private one goes through Admin's upload route. */
  getPresignedUploadUrl(file: FileTypes.ProviderGetPresignedUploadUrlDTO) {
    const to = file.access === "public" ? this.photographs : this.privateFiles
    return to.getPresignedUploadUrl(file)
  }

  async getPresignedDownloadUrl(file: FileTypes.ProviderGetFileDTO) {
    if (!isPrivateFile(file.fileKey)) return this.photographs.getPresignedDownloadUrl(file)
    await assertKept(file.fileKey)
    return privateFileLink(file.fileKey)
  }

  async getDownloadStream(file: FileTypes.ProviderGetFileDTO) {
    if (isPrivateFile(file.fileKey)) await assertKept(file.fileKey)
    return this.keeperOf(file).getDownloadStream(file)
  }

  async getAsBuffer(file: FileTypes.ProviderGetFileDTO) {
    if (isPrivateFile(file.fileKey)) await assertKept(file.fileKey)
    return this.keeperOf(file).getAsBuffer(file)
  }

  async delete(files: FileTypes.ProviderDeleteFileDTO | FileTypes.ProviderDeleteFileDTO[]) {
    for (const keeper of [this.privateFiles, this.photographs]) {
      const its = [files].flat().filter((file) => this.keeperOf(file) === keeper)
      if (its.length > 0) await keeper.delete(its)
    }
  }

  private keeperOf({ fileKey }: FileTypes.ProviderGetFileDTO): Provider {
    return isPrivateFile(fileKey) ? this.privateFiles : this.photographs
  }
}

/**
 * A private file as the folder takes it, which is made first, for the backend's own user alone. A
 * name with a folder in it loses the folder: an import names its files after the one it reads.
 */
async function inTheFolder<File extends Readonly<{ filename: string }>>(file: File): Promise<File> {
  await mkdir(PRIVATE_FOLDER, { recursive: true, mode: 0o700 })
  return { ...file, filename: path.basename(file.filename) }
}
