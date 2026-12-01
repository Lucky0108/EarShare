import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import type { Server } from 'node:http'
import { attachGateway } from '../src/ws/gateway'
import { RoomManager } from '../src/rooms/manager'
import type { Storage } from '../src/storage'
import WebSocket from 'ws'
import { TestClient, createServer, listen } from './helpers'

const storage: Storage = {
  createUpload: async () => ({ uploadUrl: '', method: 'PUT', headers: {} }),
  stat: async () => null,
  publicUrl: async (k) => k,
  deletePrefix: async () => {},
  putFile: async () => ({ sizeBytes: 0 }),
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
  attachGateway(server, manager, { readyTimeoutMs: 300, heartbeatMs: 200 })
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

async function playing(a: TestClient, b: TestClient, trackId = 't1', positionSec?: number) {
  a.send({ type: 'command', cmd: { kind: 'play', trackId, ...(positionSec !== undefined ? { positionSec } : {}) } })
  a.send({ type: 'ready', trackId, status: 'ready' })
  b.send({ type: 'ready', trackId, status: 'ready' })
  return a.next('scheduled', (m) => m.play.status === 'playing' && m.play.trackId === trackId)
}

describe('review fixes', () => {
  test('a second play while already resuming keeps the position', async () => {
    const { a, b } = await roomWithTwo()
    await playing(a, b, 't1', 90)
    a.send({ type: 'command', cmd: { kind: 'pause' } })
    const paused = await b.next('scheduled', (m) => m.play.status === 'paused')
    const afterPause = b.messages.length
    a.send({ type: 'command', cmd: { kind: 'play' } })
    b.send({ type: 'command', cmd: { kind: 'play' } })
    const resumed = await b.next('scheduled', (m) => m.play.status === 'playing')
    expect(resumed.play.positionSec).toBe(paused.play.positionSec)
    await new Promise((r) => setTimeout(r, 150))
    const later = b.messages.slice(afterPause).filter((m) => m.type === 'scheduled' && m.play.status === 'playing')
    expect(later.length).toBeGreaterThan(0)
    expect(later.every((m) => m.type === 'scheduled' && m.play.positionSec === paused.play.positionSec)).toBe(true)
  })

  test('removing the playing track schedules a stop for everyone', async () => {
    const { a, b } = await roomWithTwo()
    await playing(a, b)
    a.send({ type: 'queue', op: 'remove', trackId: 't1' })
    const s = await b.next('scheduled', (m) => m.play.status === 'stopped')
    expect(s.play.trackId).toBeNull()
  })

  test('when a track ends the next one starts, and the last one stops', async () => {
    const { a, b, code, hostId } = await roomWithTwo()
    manager.apply(code, { type: 'queueRemove', trackId: 't1' })
    manager.apply(code, { type: 'queueRemove', trackId: 't2' })
    manager.apply(code, { type: 'trackAdded', track: { id: 's1', title: 'Short', url: 'u', addedBy: hostId, sizeBytes: 1, durationSec: 0.2 } })
    manager.apply(code, { type: 'trackAdded', track: { id: 's2', title: 'Short 2', url: 'u', addedBy: hostId, sizeBytes: 1, durationSec: 0.2 } })
    a.send({ type: 'ready', trackId: 's2', status: 'ready' })
    b.send({ type: 'ready', trackId: 's2', status: 'ready' })
    await playing(a, b, 's1')
    await b.next('scheduled', (m) => m.play.status === 'playing' && m.play.trackId === 's2', 3000)
    const stop = await b.next('scheduled', (m) => m.play.status === 'stopped', 3000)
    expect(stop.play.positionSec).toBe(0)
  })

  test('broadcast state never reveals device ids', async () => {
    const { a } = await roomWithTwo()
    a.send({ type: 'chat', text: 'x' })
    const s = await a.next('state')
    expect(s.state.members.every((m) => m.deviceId === '')).toBe(true)
  })

  test('an unresponsive socket is terminated and the member marked disconnected', async () => {
    const { a, code } = await roomWithTwo()
    const silent = new WebSocket(url, { autoPong: false })
    await new Promise((r) => silent.once('open', r))
    silent.send(JSON.stringify({ type: 'join', roomCode: code, deviceId: 'dev-silent', name: 'Quiet' }))
    const joined = await a.next('state', (m) => m.state.members.some((x) => x.name === 'Quiet' && x.connected))
    const id = joined.state.members.find((x) => x.name === 'Quiet')!.id
    await a.next('state', (m) => m.state.members.some((x) => x.id === id && !x.connected), 2000)
    silent.terminate()
  })

  test('an oversized message closes the socket', async () => {
    const a = await client()
    const closed = new Promise<number>((r) => a.ws.once('close', (code) => r(code)))
    a.sendRaw('x'.repeat(64 * 1024))
    expect(await closed).toBe(1009)
  })

  test('chat is rate limited per socket', async () => {
    const { a, b } = await roomWithTwo()
    for (let i = 0; i < 30; i++) a.send({ type: 'chat', text: `m${i}` })
    await new Promise((r) => setTimeout(r, 300))
    const got = b.messages.filter((m) => m.type === 'chat').length
    expect(got).toBeGreaterThan(0)
    expect(got).toBeLessThanOrEqual(10)
  })
})

describe('gateway link imports', () => {
  const calls: Array<[string, ...unknown[]]> = []
  let reply: string | null = null
  const imports = {
    start: (code: string, memberId: string, link: string) => { calls.push(['start', code, memberId, link]); return reply },
    dismiss: (code: string, memberId: string, id: string) => { calls.push(['dismiss', code, memberId, id]) },
  }
  let srv: Server
  let wsUrl: string

  beforeEach(async () => {
    calls.length = 0
    reply = null
    srv = createServer()
    attachGateway(srv, manager, { heartbeatMs: 200, imports })
    wsUrl = await listen(srv)
  })
  afterEach(async () => {
    clients.splice(0).forEach((c) => c.close())
    await new Promise((r) => srv.close(r))
  })

  async function joined() {
    const a = await TestClient.connect(wsUrl)
    clients.push(a)
    a.send({ type: 'create', deviceId: 'dev-a', name: 'Amber Otter' })
    const w = await a.next('welcome')
    return { a, code: w.state.code, me: w.memberId }
  }

  test('an import is handed to the service', async () => {
    const { a, code, me } = await joined()
    a.send({ type: 'import', url: 'https://youtu.be/dQw4w9WgXcQ' })
    a.send({ type: 'importDismiss', id: 'i1' })
    a.send({ type: 'ping', t0: 1 })
    await a.next('pong')
    expect(calls).toEqual([['start', code, me, 'https://youtu.be/dQw4w9WgXcQ'], ['dismiss', code, me, 'i1']])
  })

  test('a refusal goes back to the sender as IMPORT_REJECTED', async () => {
    const { a } = await joined()
    reply = 'nope'
    a.send({ type: 'import', url: 'x' })
    expect(await a.next('error')).toEqual({ type: 'error', code: 'IMPORT_REJECTED', message: 'nope' })
  })

  test('imports share the chat rate limit', async () => {
    const { a } = await joined()
    for (let i = 0; i < 9; i++) a.send({ type: 'import', url: `u${i}` })
    a.send({ type: 'ping', t0: 1 })
    await a.next('pong')
    expect(calls.filter((c) => c[0] === 'start')).toHaveLength(8)
    expect(a.messages.some((m) => m.type === 'error' && m.code === 'IMPORT_REJECTED' && /slow down/i.test(m.message))).toBe(true)
  })

  test('guests cannot import in host-only mode', async () => {
    const { a, code } = await joined()
    a.send({ type: 'setMode', mode: 'host' })
    await a.next('state', (m) => m.state.mode === 'host')
    const b = await TestClient.connect(wsUrl)
    clients.push(b)
    b.send({ type: 'join', roomCode: code, deviceId: 'dev-b', name: 'Neon Owl' })
    await b.next('welcome')
    b.send({ type: 'import', url: 'x' })
    expect((await b.next('error')).code).toBe('FORBIDDEN')
    expect(calls).toEqual([])
  })
})

test('without an import service the link is refused politely', async () => {
  const a = await client()
  a.send({ type: 'create', deviceId: 'dev-a', name: 'Amber Otter' })
  await a.next('welcome')
  a.send({ type: 'import', url: 'https://youtu.be/dQw4w9WgXcQ' })
  expect(await a.next('error')).toEqual({ type: 'error', code: 'IMPORT_REJECTED', message: 'Adding songs from links is turned off on this server.' })
})
