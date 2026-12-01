import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { LocalStorage } from '../src/storage/local'
import { S3Storage } from '../src/storage/s3'
import { loadConfig } from '../src/config'

describe('LocalStorage', () => {
  let root: string
  let storage: LocalStorage
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'earshare-'))
    storage = new LocalStorage(root, 'http://localhost:8080')
  })
  afterEach(() => rm(root, { recursive: true, force: true }))

  async function put(key: string, bytes: number) {
    const p = join(root, key)
    await mkdir(dirname(p), { recursive: true })
    await writeFile(p, Buffer.alloc(bytes))
  }

  test('stat returns size for a stored file and null for a missing one', async () => {
    await put('rooms/ABC234/t1', 1234)
    expect(await storage.stat('rooms/ABC234/t1')).toEqual({ sizeBytes: 1234 })
    expect(await storage.stat('rooms/ABC234/nope')).toBeNull()
  })

  test('deletePrefix removes everything under the room', async () => {
    await put('rooms/ABC234/t1', 1)
    await put('rooms/ABC234/t2', 1)
    await put('rooms/XYZ789/t3', 1)
    await storage.deletePrefix('rooms/ABC234/')
    expect(await storage.stat('rooms/ABC234/t1')).toBeNull()
    expect(await storage.stat('rooms/XYZ789/t3')).toEqual({ sizeBytes: 1 })
  })

  test('createUpload and publicUrl point at the server file route', async () => {
    const up = await storage.createUpload('rooms/ABC234/t1', 'audio/mpeg', 10)
    expect(up).toEqual({ uploadUrl: 'http://localhost:8080/files/rooms/ABC234/t1', method: 'PUT', headers: { 'content-type': 'audio/mpeg' } })
    expect(await storage.publicUrl('rooms/ABC234/t1')).toBe('http://localhost:8080/files/rooms/ABC234/t1')
  })

  test('putFile copies a local file into storage', async () => {
    const src = join(root, 'incoming.m4a')
    await writeFile(src, Buffer.alloc(321))
    expect(await storage.putFile('rooms/ABC234/t9', src, 'audio/mp4')).toEqual({ sizeBytes: 321 })
    expect(await storage.stat('rooms/ABC234/t9')).toEqual({ sizeBytes: 321 })
  })

  test('rejects keys that escape the root', async () => {
    await expect(storage.stat('../etc/passwd')).rejects.toThrow()
  })
})

describe('S3Storage', () => {
  test('putFile sends one PutObject with the size and type', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'earshare-'))
    const src = join(dir, 'a.m4a')
    await writeFile(src, Buffer.alloc(77))
    const store = new S3Storage({ endpoint: 'https://e', bucket: 'earshare', accessKeyId: 'k', secretAccessKey: 's' })
    const sent: Array<{ input: Record<string, unknown>; constructor: { name: string } }> = []
    ;(store as unknown as { client: { send: (c: never) => Promise<unknown> } }).client.send = async (c) => { sent.push(c); return {} }
    expect(await store.putFile('rooms/ABC234/t1', src, 'audio/mp4')).toEqual({ sizeBytes: 77 })
    expect(sent).toHaveLength(1)
    expect(sent[0]!.constructor.name).toBe('PutObjectCommand')
    expect(sent[0]!.input).toMatchObject({ Bucket: 'earshare', Key: 'rooms/ABC234/t1', ContentType: 'audio/mp4', ContentLength: 77 })
    await rm(dir, { recursive: true, force: true })
  })

  const s3 = new S3Storage({ endpoint: 'https://acct.r2.cloudflarestorage.com', bucket: 'earshare', accessKeyId: 'k', secretAccessKey: 's' })
  test('createUpload returns a presigned PUT url for the key', async () => {
    const up = await s3.createUpload('rooms/ABC234/t1', 'audio/mpeg', 10)
    expect(up.method).toBe('PUT')
    expect(up.uploadUrl).toContain('/earshare/rooms/ABC234/t1')
    expect(up.uploadUrl).toContain('X-Amz-Signature=')
    expect(up.headers).toEqual({ 'content-type': 'audio/mpeg' })
  })
  test('publicUrl uses the public base url when configured', async () => {
    const pub = new S3Storage({ endpoint: 'https://e', bucket: 'b', accessKeyId: 'k', secretAccessKey: 's', publicBaseUrl: 'https://cdn.example.com/' })
    expect(await pub.publicUrl('rooms/ABC234/t1')).toBe('https://cdn.example.com/rooms/ABC234/t1')
  })
  test('publicUrl is presigned otherwise', async () => {
    expect(await s3.publicUrl('rooms/ABC234/t1')).toContain('X-Amz-Signature=')
  })
})

describe('loadConfig', () => {
  test('link imports are on by default with standard program names', () => {
    expect(loadConfig({}).imports).toEqual({ enabled: true, ytdlpPath: 'yt-dlp', ffmpegPath: 'ffmpeg', cookiesB64: undefined, proxy: undefined })
  })
  test('link imports can be turned off and configured', () => {
    expect(loadConfig({ LINK_IMPORTS: 'off' }).imports.enabled).toBe(false)
    expect(loadConfig({ YTDLP_PATH: '/x/yt', FFMPEG_PATH: '/x/ff', YTDLP_COOKIES: 'Yw==', YTDLP_PROXY: 'http://p' }).imports)
      .toEqual({ enabled: true, ytdlpPath: '/x/yt', ffmpegPath: '/x/ff', cookiesB64: 'Yw==', proxy: 'http://p' })
  })
  test('defaults to local storage on port 8080', () => {
    expect(loadConfig({})).toMatchObject({ port: 8080, storage: { kind: 'local' } })
  })
  test('s3 without bucket vars throws naming the missing vars', () => {
    expect(() => loadConfig({ STORAGE: 's3' })).toThrow(/S3_ENDPOINT.*S3_BUCKET.*S3_ACCESS_KEY_ID.*S3_SECRET_ACCESS_KEY/)
  })
  test('s3 with all vars parses', () => {
    const cfg = loadConfig({ STORAGE: 's3', S3_ENDPOINT: 'e', S3_BUCKET: 'b', S3_ACCESS_KEY_ID: 'k', S3_SECRET_ACCESS_KEY: 's', PORT: '9000' })
    expect(cfg).toMatchObject({ port: 9000, storage: { kind: 's3', bucket: 'b' } })
  })
})
