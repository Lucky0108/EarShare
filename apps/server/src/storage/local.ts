import { copyFile, mkdir, rm, stat } from 'node:fs/promises'
import { dirname, resolve, sep } from 'node:path'
import type { Storage, UploadTarget } from './types'

/** Development storage: files live on the server's disk and are served by the /files route. */
export class LocalStorage implements Storage {
  readonly root: string

  constructor(root: string, private readonly baseUrl: string) {
    this.root = resolve(root)
  }

  pathFor(key: string): string {
    const full = resolve(this.root, key)
    if (full !== this.root && !full.startsWith(this.root + sep)) throw new Error(`Invalid storage key: ${key}`)
    return full
  }

  private url(key: string) {
    return `${this.baseUrl.replace(/\/$/, '')}/files/${key}`
  }

  async createUpload(key: string, contentType: string, _sizeBytes?: number): Promise<UploadTarget> {
    this.pathFor(key)
    return { uploadUrl: this.url(key), method: 'PUT', headers: { 'content-type': contentType } }
  }

  async stat(key: string) {
    try {
      const s = await stat(this.pathFor(key))
      return s.isFile() ? { sizeBytes: s.size } : null
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw err
    }
  }

  async publicUrl(key: string) {
    this.pathFor(key)
    return this.url(key)
  }

  async deletePrefix(prefix: string) {
    await rm(this.pathFor(prefix), { recursive: true, force: true })
  }

  async putFile(key: string, filePath: string, _contentType: string) {
    const dest = this.pathFor(key)
    await mkdir(dirname(dest), { recursive: true })
    await copyFile(filePath, dest)
    return { sizeBytes: (await stat(dest)).size }
  }
}
