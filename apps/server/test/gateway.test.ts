import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import type { Server } from 'node:http'
import { attachGateway } from '../src/ws/gateway'
import { RoomManager } from '../src/rooms/manager'
import type { Storage } from '../src/storage'
import { TestClient, createServer, listen } from './helpers'

const storage: Storage = {
  createUpload: async () => ({ uploadUrl: '', method: 'PUT', headers: {} }),
  stat: async () => null,
  publicUrl: async (k) => k,
  deletePrefix: async () => {},
}

let server: Server
let manager: RoomManager
let url: string
const clients: TestClient[] = []

async function client() {
  const c = await TestClient.connect(url)
  clients.push(c)
  return c
}

async function roomWithTwo() {
  const a = await client()
  a.send({ type: 'create', deviceId: 'dev-a', name: 'Amber Otter' })
  const wa = await a.next('welcome')
  const b = await client()
  b.send({ type: 'join', roomCode: wa.state.code, deviceId: 'dev-b', name: 'Neon Owl' })
  const wb = await b.next('welcome')
  manager.apply(wa.state.code, { type: 'trackAdded', track: { id: 't1', title: 'Song', url: 'u', addedBy: wa.memberId, sizeBytes: 1 } })
  manager.apply(wa.state.code, { type: 'trackAdded', track: { id: 't2', title: 'Song 2', url: 'u2', addedBy: wa.memberId, sizeBytes: 1 } })
  return { a, b, code: wa.state.code, hostId: wa.memberId, guestId: wb.memberId }
}

beforeEach(async () => {
  manager = new RoomManager(storage)
  server = createServer()
  attachGateway(server, manager, { readyTimeoutMs: 300 })
  url = await listen(server)
})

afterEach(async () => {
  clients.splice(0).forEach((c) => c.close())
  manager.dispose()
  await new Promise((r) => server.close(r))
})

describe('gateway', () => {
  test('ping returns t0 with server receive/send stamps', async () => {
    const a = await client()
    a.send({ type: 'ping', t0: 12345 })
    const pong = await a.next('pong')
    expect(pong.t0).toBe(12345)
    expect(pong.t1).toBeLessThanOrEqual(pong.t2)
  })

  test('create returns a welcome with a fresh room', async () => {
    const a = await client()
    a.send({ type: 'create', deviceId: 'dev-a', name: 'Amber Otter' })
    const w = await a.next('welcome')
    expect(w.state.hostId).toBe(w.memberId)
    expect(typeof w.serverTime).toBe('number')
  })

  test('join to an unknown code returns ROOM_NOT_FOUND', async () => {
    const a = await client()
    a.send({ type: 'join', roomCode: 'ZZZZZZ', deviceId: 'dev-a', name: 'A' })
    expect((await a.next('error')).code).toBe('ROOM_NOT_FOUND')
  })

  test('garbage JSON returns BAD_MESSAGE and keeps the socket open', async () => {
    const a = await client()
    a.sendRaw('{nope')
    expect((await a.next('error')).code).toBe('BAD_MESSAGE')
    a.send({ type: 'ping', t0: 1 })
    await a.next('pong')
  })

  test('commands before joining a room are forbidden', async () => {
    const a = await client()
    a.send({ type: 'command', cmd: { kind: 'pause' } })
    expect((await a.next('error')).code).toBe('FORBIDDEN')
  })

  test('guest command in host mode is FORBIDDEN', async () => {
    const { a, b } = await roomWithTwo()
    a.send({ type: 'setMode', mode: 'host' })
    await b.next('state', (m) => m.state.mode === 'host')
    b.send({ type: 'command', cmd: { kind: 'play', trackId: 't1' } })
    expect((await b.next('error')).code).toBe('FORBIDDEN')
  })

  test('guest cannot change mode', async () => {
    const { b } = await roomWithTwo()
    b.send({ type: 'setMode', mode: 'host' })
    expect((await b.next('error')).code).toBe('FORBIDDEN')
  })

  test('play announces loading, then schedules the same future start for everyone once all are ready', async () => {
    const { a, b } = await roomWithTwo()
    a.send({ type: 'command', cmd: { kind: 'play', trackId: 't1' } })
    const loading = await b.next('scheduled', (m) => m.play.status === 'loading')
    expect(loading.play.trackId).toBe('t1')
    const before = Date.now()
    a.send({ type: 'ready', trackId: 't1', status: 'ready' })
    b.send({ type: 'ready', trackId: 't1', status: 'ready' })
    const [sa, sb] = await Promise.all([
      a.next('scheduled', (m) => m.play.status === 'playing'),
      b.next('scheduled', (m) => m.play.status === 'playing'),
    ])
    expect(sa.play.startAtServerTime).toBe(sb.play.startAtServerTime)
    expect(sa.play.startAtServerTime!).toBeGreaterThanOrEqual(before + 300)
    expect(sa.play).toMatchObject({ trackId: 't1', positionSec: 0 })
  })

  test('play proceeds when one member reports failed', async () => {
    const { a, b } = await roomWithTwo()
    a.send({ type: 'command', cmd: { kind: 'play', trackId: 't1' } })
    await a.next('scheduled', (m) => m.play.status === 'loading')
    a.send({ type: 'ready', trackId: 't1', status: 'ready' })
    b.send({ type: 'ready', trackId: 't1', status: 'failed' })
    const s = await a.next('scheduled', (m) => m.play.status === 'playing', 250)
    expect(s.play.trackId).toBe('t1')
  })

  test('play proceeds after the timeout when a member stays silent', async () => {
    const { a } = await roomWithTwo()
    a.send({ type: 'command', cmd: { kind: 'play', trackId: 't1' } })
    a.send({ type: 'ready', trackId: 't1', status: 'ready' })
    const s = await a.next('scheduled', (m) => m.play.status === 'playing', 1000)
    expect(s.play.trackId).toBe('t1')
  })

  test('a newer command cancels a pending play', async () => {
    const { a } = await roomWithTwo()
    a.send({ type: 'command', cmd: { kind: 'play', trackId: 't1' } })
    await a.next('scheduled', (m) => m.play.status === 'loading')
    a.send({ type: 'command', cmd: { kind: 'play', trackId: 't2' } })
    const s = await a.next('scheduled', (m) => m.play.status === 'playing', 1000)
    expect(s.play.trackId).toBe('t2')
  })

  test('pause then seek keep position; late joiner receives current play state', async () => {
    const { a, b, code } = await roomWithTwo()
    a.send({ type: 'command', cmd: { kind: 'play', trackId: 't1', positionSec: 30 } })
    a.send({ type: 'ready', trackId: 't1', status: 'ready' })
    b.send({ type: 'ready', trackId: 't1', status: 'ready' })
    const playing = await a.next('scheduled', (m) => m.play.status === 'playing')

    const c = await client()
    c.send({ type: 'join', roomCode: code, deviceId: 'dev-c', name: 'Late' })
    const w = await c.next('welcome')
    expect(w.state.play).toEqual(playing.play)

    a.send({ type: 'command', cmd: { kind: 'seek', positionSec: 90 } })
    const seek = await b.next('scheduled', (m) => m.play.positionSec === 90)
    expect(seek.play.status).toBe('playing')

    a.send({ type: 'command', cmd: { kind: 'pause' } })
    const paused = await b.next('scheduled', (m) => m.play.status === 'paused')
    expect(paused.play.positionSec).toBeGreaterThanOrEqual(90)
    expect(paused.play.startAtServerTime).not.toBeNull()
  })

  test('next moves to the following track', async () => {
    const { a, b } = await roomWithTwo()
    a.send({ type: 'command', cmd: { kind: 'play', trackId: 't1' } })
    await a.next('scheduled', (m) => m.play.status === 'loading')
    a.send({ type: 'command', cmd: { kind: 'next' } })
    const s = await b.next('scheduled', (m) => m.play.status === 'loading' && m.play.trackId === 't2')
    expect(s.play.positionSec).toBe(0)
  })

  test('chat is broadcast to the room', async () => {
    const { a, b } = await roomWithTwo()
    a.send({ type: 'chat', text: 'hello' })
    const m = await b.next('chat')
    expect(m.message.text).toBe('hello')
  })

  test('reactions are broadcast to the room', async () => {
    const { a, b, hostId } = await roomWithTwo()
    a.send({ type: 'react', emoji: '🔥' })
    expect(await b.next('reaction')).toEqual({ type: 'reaction', memberId: hostId, emoji: '🔥' })
  })

  test('syncReport updates the member quality', async () => {
    const { a, b, guestId } = await roomWithTwo()
    b.send({ type: 'syncReport', rtt: 300, jitter: 1 })
    const s = await a.next('state', (m) => m.state.members.some((x) => x.id === guestId && x.quality === 'poor'))
    expect(s.state.members.find((x) => x.id === guestId)!.rtt).toBe(300)
  })

  test('closing a socket marks the member disconnected', async () => {
    const { a, b, guestId } = await roomWithTwo()
    b.close()
    await a.next('state', (m) => m.state.members.some((x) => x.id === guestId && !x.connected))
  })
})
