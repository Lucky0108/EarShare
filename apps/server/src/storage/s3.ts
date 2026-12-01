import { DeleteObjectsCommand, GetObjectCommand, HeadObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { createReadStream } from 'node:fs'
import { stat as statFile } from 'node:fs/promises'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import type { Storage, UploadTarget } from './types'

export interface S3Options {
  endpoint: string
  bucket: string
  accessKeyId: string
  secretAccessKey: string
  publicBaseUrl?: string
  region?: string
}

const UPLOAD_URL_TTL_SEC = 10 * 60
const DOWNLOAD_URL_TTL_SEC = 6 * 60 * 60

/** Production storage on any S3-compatible bucket (Cloudflare R2 by default). */
export class S3Storage implements Storage {
  private readonly client: S3Client

  constructor(private readonly opts: S3Options) {
    this.client = new S3Client({
      endpoint: opts.endpoint,
      region: opts.region ?? 'auto',
      forcePathStyle: true,
      credentials: { accessKeyId: opts.accessKeyId, secretAccessKey: opts.secretAccessKey },
    })
  }

  async createUpload(key: string, contentType: string, _sizeBytes?: number): Promise<UploadTarget> {
    const cmd = new PutObjectCommand({ Bucket: this.opts.bucket, Key: key, ContentType: contentType })
    const uploadUrl = await getSignedUrl(this.client, cmd, { expiresIn: UPLOAD_URL_TTL_SEC })
    return { uploadUrl, method: 'PUT', headers: { 'content-type': contentType } }
  }

  async stat(key: string) {
    try {
      const head = await this.client.send(new HeadObjectCommand({ Bucket: this.opts.bucket, Key: key }))
      return { sizeBytes: head.ContentLength ?? 0 }
    } catch (err) {
      const status = (err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode
      if (status === 404) return null
      throw err
    }
  }

  async publicUrl(key: string) {
    if (this.opts.publicBaseUrl) return `${this.opts.publicBaseUrl.replace(/\/$/, '')}/${key}`
    return getSignedUrl(this.client, new GetObjectCommand({ Bucket: this.opts.bucket, Key: key }), { expiresIn: DOWNLOAD_URL_TTL_SEC })
  }

  async deletePrefix(prefix: string) {
    let token: string | undefined
    do {
      const page = await this.client.send(new ListObjectsV2Command({ Bucket: this.opts.bucket, Prefix: prefix, ContinuationToken: token }))
      const keys = (page.Contents ?? []).flatMap((o) => (o.Key ? [{ Key: o.Key }] : []))
      if (keys.length) await this.client.send(new DeleteObjectsCommand({ Bucket: this.opts.bucket, Delete: { Objects: keys } }))
      token = page.IsTruncated ? page.NextContinuationToken : undefined
    } while (token)
  }

  async putFile(key: string, filePath: string, contentType: string) {
    const { size } = await statFile(filePath)
    await this.client.send(new PutObjectCommand({
      Bucket: this.opts.bucket, Key: key, ContentType: contentType, ContentLength: size, Body: createReadStream(filePath),
    }))
    return { sizeBytes: size }
  }
}
