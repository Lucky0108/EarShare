import { randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import Fastify, { type FastifyInstance, type FastifyReply } from 'fastify'
import { z } from 'zod'
import { ALLOWED_AUDIO_TYPES, MAX_UPLOAD_BYTES, canPerform, normalizeContentType, validateUpload, type Track } from '@earshare/core'
import type { Config } from '../config'
import type { RoomManager } from '../rooms/manager'
import { LocalStorage, trackKey, type Storage } from '../storage'

const UploadRequest = z.object({
  deviceId: z.string().min(1),
  fileName: z.string().min(1).max(300),
  contentType: z.string().min(1),
  sizeBytes: z.number().int(),
})

const CompleteRequest = z.object({
  deviceId: z.string().min(1),
  title: z.string().trim().min(1).max(200),
  durationSec: z.number().positive().optional(),
})

interface IssuedUpload {
  code: string
  deviceId: string
  memberId: string
}

const reject = (reply: FastifyReply, status: number, code: string, message: string) => reply.code(status).send({ code, message })

export function buildApp(manager: RoomManager, storage: Storage, cfg: Config, extra: { importsEnabled?: boolean } = {}): FastifyInstance {
  const app = Fastify({ logger: false, bodyLimit: MAX_UPLOAD_BYTES + 1024 })
  const issued = new Map<string, IssuedUpload>()

  app.addHook('onRequest', async (req, reply) => {
    const origin = req.headers.origin
    const allowed = cfg.corsOrigin === '*' ? '*' : cfg.corsOrigin.split(',').map((o) => o.trim()).find((o) => o === origin)
    if (allowed) {
      reply.header('access-control-allow-origin', allowed)
      reply.header('vary', 'origin')
      reply.header('access-control-allow-methods', 'GET,POST,PUT,OPTIONS')
      reply.header('access-control-allow-headers', 'content-type')
    }
    if (req.method === 'OPTIONS') return reply.code(204).send()
  })

  app.get('/health', async () => ({ ok: true, imports: !!extra.importsEnabled }))

  /** Resolves the room and the member behind a device, or replies with the right error. */
  function memberFor(reply: FastifyReply, code: string, deviceId: string) {
    const state = manager.get(code)
    if (!state) return void reject(reply, 404, 'ROOM_NOT_FOUND', 'That room does not exist or has ended')
    const member = state.members.find((m) => m.deviceId === deviceId)
    if (!member || !canPerform(state, member.id, 'upload')) return void reject(reply, 403, 'FORBIDDEN', 'Only the host can add songs right now')
    return { state, member }
  }

  app.post<{ Params: { code: string } }>('/rooms/:code/uploads', async (req, reply) => {
    const body = UploadRequest.safeParse(req.body)
    if (!body.success) return reject(reply, 400, 'BAD_MESSAGE', 'Invalid upload request')
    const code = req.params.code.toUpperCase()
    const ctx = memberFor(reply, code, body.data.deviceId)
    if (!ctx) return reply
    const problem = validateUpload(body.data.contentType, body.data.sizeBytes)
    if (problem) return reject(reply, 400, 'UPLOAD_REJECTED', problem)

    const trackId = randomUUID()
    const target = await storage.createUpload(trackKey(code, trackId), normalizeContentType(body.data.contentType), body.data.sizeBytes)
    issued.set(trackId, { code, deviceId: body.data.deviceId, memberId: ctx.member.id })
    return { trackId, ...target }
  })

  app.post<{ Params: { code: string; trackId: string } }>('/rooms/:code/uploads/:trackId/complete', async (req, reply) => {
    const body = CompleteRequest.safeParse(req.body)
    if (!body.success) return reject(reply, 400, 'BAD_MESSAGE', 'Invalid request')
    const code = req.params.code.toUpperCase()
    const ctx = memberFor(reply, code, body.data.deviceId)
    if (!ctx) return reply
    const upload = issued.get(req.params.trackId)
    if (!upload || upload.code !== code || upload.deviceId !== body.data.deviceId) {
      return reject(reply, 400, 'UPLOAD_REJECTED', 'Unknown upload')
    }
    const key = trackKey(code, req.params.trackId)
    const stored = await storage.stat(key)
    if (!stored || stored.sizeBytes <= 0) return reject(reply, 400, 'UPLOAD_REJECTED', 'The file never finished uploading')
    if (stored.sizeBytes > MAX_UPLOAD_BYTES) {
      await storage.deletePrefix(key)
      return reject(reply, 400, 'UPLOAD_REJECTED', 'Songs can be at most 30 MB.')
    }
    issued.delete(req.params.trackId)
    const track: Track = {
      id: req.params.trackId,
      title: body.data.title,
      url: await storage.publicUrl(key),
      durationSec: body.data.durationSec,
      addedBy: ctx.member.id,
      sizeBytes: stored.sizeBytes,
    }
    manager.apply(code, { type: 'trackAdded', track })
    return { track }
  })

  if (storage instanceof LocalStorage) registerLocalFiles(app, storage)

  return app
}

/** Development-only file hosting that mimics a bucket's PUT/GET. */
function registerLocalFiles(app: FastifyInstance, storage: LocalStorage) {
  app.addContentTypeParser(/^audio\//, { parseAs: 'buffer', bodyLimit: MAX_UPLOAD_BYTES }, (_req, body, done) => done(null, body))

  app.put<{ Params: { '*': string } }>('/files/*', async (req, reply) => {
    if (!ALLOWED_AUDIO_TYPES.includes(normalizeContentType(req.headers['content-type'] ?? '')) || !Buffer.isBuffer(req.body)) {
      return reply.code(415).send({ code: 'UPLOAD_REJECTED', message: 'Only audio files can be uploaded' })
    }
    const path = storage.pathFor(req.params['*'])
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, req.body)
    return { ok: true }
  })

  app.get<{ Params: { '*': string } }>('/files/*', async (req, reply) => {
    const key = req.params['*']
    if (!(await storage.stat(key))) return reply.code(404).send({ code: 'NOT_FOUND', message: 'No such file' })
    return reply.header('cache-control', 'private, max-age=3600').type('application/octet-stream').send(createReadStream(storage.pathFor(key)))
  })
}
