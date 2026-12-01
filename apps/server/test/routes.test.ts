import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../src/http/routes'
import { RoomManager } from '../src/rooms/manager'
import { LocalStorage } from '../src/storage'
import { loadConfig } from '../src/config'

let root: string
let app: FastifyInstance
let manager: RoomManager
let code: string

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'earshare-routes-'))
  const storage = new LocalStorage(root, 'http://localhost:8080')
  manager = new RoomManager(storage)
  app = buildApp(manager, storage, loadConfig({ CORS_ORIGIN: 'http://localhost:3000' }))
  code = manager.create('dev-host', 'Host').state.code
  manager.connect(code, 'dev-guest', 'Guest')
})

afterEach(async () => {
  manager.dispose()
  await app.close()
  await rm(root, { recursive: true, force: true })
})

const requestUpload = (body: Record<string, unknown>, room = code) =>
  app.inject({ method: 'POST', url: `/rooms/${room}/uploads`, payload: { deviceId: 'dev-host', fileName: 'song.mp3', contentType: 'audio/mpeg', sizeBytes: 4, ...body } })

describe('routes', () => {
  test('health is ok', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' })
    expect(res.json()).toEqual({ ok: true, imports: false })
  })

  test('health reports when link imports are on', async () => {
    const on = buildApp(manager, new LocalStorage(root, 'http://localhost:8080'), loadConfig({}), { importsEnabled: true })
    expect((await on.inject({ method: 'GET', url: '/health' })).json()).toEqual({ ok: true, imports: true })
    await on.close()
  })

  test('CORS headers allow the web origin', async () => {
    const res = await app.inject({ method: 'OPTIONS', url: `/rooms/${code}/uploads`, headers: { origin: 'http://localhost:3000' } })
    expect(res.statusCode).toBe(204)
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:3000')
  })

  test('rejects non-audio', async () => {
    const res = await requestUpload({ contentType: 'text/plain' })
    expect(res.statusCode).toBe(400)
    expect(res.json().code).toBe('UPLOAD_REJECTED')
  })

  test('rejects > 30 MB', async () => {
    const res = await requestUpload({ sizeBytes: 31457281 })
    expect(res.statusCode).toBe(400)
    expect(res.json().code).toBe('UPLOAD_REJECTED')
  })

  test('unknown room is 404', async () => {
    expect((await requestUpload({}, 'ZZZZZZ')).statusCode).toBe(404)
  })

  test('a device that is not in the room is 403', async () => {
    expect((await requestUpload({ deviceId: 'stranger' })).statusCode).toBe(403)
  })

  test('guest in host mode is 403', async () => {
    manager.apply(code, { type: 'setMode', mode: 'host' })
    expect((await requestUpload({ deviceId: 'dev-guest' })).statusCode).toBe(403)
  })

  test('track not queued before complete', async () => {
    const up = await requestUpload({})
    expect(up.statusCode).toBe(200)
    const { trackId, uploadUrl } = up.json()
    expect(manager.get(code)!.queue).toEqual([])

    const path = new URL(uploadUrl).pathname
    const put = await app.inject({ method: 'PUT', url: path, payload: Buffer.from([1, 2, 3, 4]), headers: { 'content-type': 'audio/mpeg' } })
    expect(put.statusCode).toBe(200)

    const done = await app.inject({ method: 'POST', url: `/rooms/${code}/uploads/${trackId}/complete`, payload: { deviceId: 'dev-host', title: 'My Song', durationSec: 180 } })
    expect(done.statusCode).toBe(200)
    expect(manager.get(code)!.queue).toHaveLength(1)
    expect(done.json().track).toMatchObject({ id: trackId, title: 'My Song', durationSec: 180, sizeBytes: 4 })

    const get = await app.inject({ method: 'GET', url: path })
    expect(get.statusCode).toBe(200)
    expect(get.rawPayload).toEqual(Buffer.from([1, 2, 3, 4]))
  })

  test('complete with no stored object is 400', async () => {
    const { trackId } = (await requestUpload({})).json()
    const res = await app.inject({ method: 'POST', url: `/rooms/${code}/uploads/${trackId}/complete`, payload: { deviceId: 'dev-host', title: 'x' } })
    expect(res.statusCode).toBe(400)
  })

  test('complete for a track id that was never issued is 400', async () => {
    const res = await app.inject({ method: 'POST', url: `/rooms/${code}/uploads/not-issued/complete`, payload: { deviceId: 'dev-host', title: 'x' } })
    expect(res.statusCode).toBe(400)
  })

  test('local PUT rejects non-audio content', async () => {
    const res = await app.inject({ method: 'PUT', url: `/files/rooms/${code}/x`, payload: 'hello', headers: { 'content-type': 'text/plain' } })
    expect(res.statusCode).toBe(415)
  })
})
