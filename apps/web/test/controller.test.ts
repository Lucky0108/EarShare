import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { RoomState } from '@earshare/core'
import { RoomController } from '@/lib/room-controller'
import { createRoomStore } from '@/store/room'
import { FakeAudioContext, FakeWebSocket, okFetch } from './fakes'

let t = 100_000
const flush = () => vi.advanceTimersByTimeAsync(0)

function room(over: Partial<RoomState> = {}): RoomState {
  return {
    code: 'ABC234', hostId: 'me', mode: 'everyone',
    members: [{ id: 'me', deviceId: 'd', name: 'Me', joinedAt: 1, connected: true }],
    queue: [{ id: 't1', title: 'Song', url: 'https://f/t1', addedBy: 'me', sizeBytes: 1 }],
    play: { status: 'stopped', trackId: null, positionSec: 0, startAtServerTime: null },
    spatial: { enabled: false, listener: { x: 0.5, y: 0.5 }, positions: { me: { x: 0.5, y: 0.15 } } },
    chat: [],
    imports: [],
    ...over,
  }
}

function setup(fetchImpl = okFetch, opts: { synced?: boolean } = {}) {
  const ctx = new FakeAudioContext()
  const store = createRoomStore()
  const controller = new RoomController({
    serverUrl: 'http://server', store, now: () => t,
    WebSocketImpl: FakeWebSocket as unknown as typeof WebSocket,
    audioContext: ctx as unknown as AudioContext, fetchImpl,
  })
  const ws = FakeWebSocket.instances.at(-1)!
  ws.open()
  const sync = () => { for (let i = 0; i < 5; i++) ws.receive({ type: 'pong', t0: t, t1: t, t2: t }) }
  if (opts.synced !== false) sync()
  const sent = () => ws.sent.map((d) => JSON.parse(d))
  return { ctx, store, controller, ws, sent, sync }
}

beforeEach(() => { vi.useFakeTimers(); FakeWebSocket.instances = []; t = 100_000 })
afterEach(() => vi.useRealTimers())

describe('RoomController', () => {
  test('create sends create, then rejoins by code after the welcome', async () => {
    const { controller, ws, sent, store } = setup()
    controller.createRoom('dev-1', 'Amber Otter')
    expect(sent().find((m) => m.type === 'create')).toMatchObject({ type: 'create', deviceId: 'dev-1' })
    ws.receive({ type: 'welcome', memberId: 'me', state: room(), serverTime: t })
    expect(store.getState().room?.code).toBe('ABC234')
    expect(store.getState().memberId).toBe('me')
    ws.drop()
    vi.advanceTimersByTime(500)
    const ws2 = FakeWebSocket.instances.at(-1)!
    ws2.open()
    expect(JSON.parse(ws2.sent[0]!)).toMatchObject({ type: 'join', roomCode: 'ABC234', deviceId: 'dev-1' })
    controller.dispose()
  })

  test('a loading play state fetches the track and reports ready', async () => {
    const { controller, ws, sent } = setup()
    controller.joinRoom('ABC234', 'd', 'Me')
    ws.receive({ type: 'welcome', memberId: 'me', state: room(), serverTime: t })
    ws.receive({ type: 'scheduled', play: { status: 'loading', trackId: 't1', positionSec: 0, startAtServerTime: null } })
    await flush()
    expect(sent().filter((m) => m.type === 'ready')).toEqual([{ type: 'ready', trackId: 't1', status: 'ready' }])
    controller.dispose()
  })

  test('a track that cannot be decoded reports failed and is marked in the store', async () => {
    const { controller, ctx, ws, sent, store } = setup()
    ctx.decodeFails = true
    controller.joinRoom('ABC234', 'd', 'Me')
    ws.receive({ type: 'welcome', memberId: 'me', state: room(), serverTime: t })
    ws.receive({ type: 'scheduled', play: { status: 'loading', trackId: 't1', positionSec: 0, startAtServerTime: null } })
    await flush()
    expect(sent().find((m) => m.type === 'ready')).toEqual({ type: 'ready', trackId: 't1', status: 'failed' })
    expect(store.getState().trackStatus.t1).toBe('failed')
    controller.dispose()
  })

  test('a scheduled play starts at the mapped audio time', async () => {
    const { controller, ctx, ws } = setup()
    controller.joinRoom('ABC234', 'd', 'Me')
    ws.receive({ type: 'welcome', memberId: 'me', state: room(), serverTime: t })
    ws.receive({ type: 'scheduled', play: { status: 'loading', trackId: 't1', positionSec: 0, startAtServerTime: null } })
    await flush()
    ws.receive({ type: 'scheduled', play: { status: 'playing', trackId: 't1', positionSec: 4, startAtServerTime: t + 2000 } })
    await flush()
    const started = ctx.sources.filter((s) => s.started).at(-1)!.started!
    expect(started[0]).toBeCloseTo(12, 6)
    expect(started[1]).toBe(4)
    controller.dispose()
  })

  test('a late joiner starts mid-track at the caught-up position', async () => {
    const { controller, ctx, ws } = setup()
    controller.joinRoom('ABC234', 'd', 'Me')
    ws.receive({ type: 'welcome', memberId: 'me', serverTime: t, state: room({ play: { status: 'playing', trackId: 't1', positionSec: 10, startAtServerTime: t - 5000 } }) })
    await flush()
    const started = ctx.sources.filter((s) => s.started).at(-1)!.started!
    expect(started[0]).toBe(10)
    expect(started[1]).toBeCloseTo(15, 6)
    controller.dispose()
  })

  test('a scheduled pause stops at the mapped time', async () => {
    const { controller, ctx, ws } = setup()
    controller.joinRoom('ABC234', 'd', 'Me')
    ws.receive({ type: 'welcome', memberId: 'me', serverTime: t, state: room({ play: { status: 'playing', trackId: 't1', positionSec: 0, startAtServerTime: t } }) })
    await flush()
    ws.receive({ type: 'scheduled', play: { status: 'paused', trackId: 't1', positionSec: 3, startAtServerTime: t + 1000 } })
    expect(ctx.sources.filter((s) => s.started).at(-1)!.stoppedAt).toBeCloseTo(11, 6)
    controller.dispose()
  })

  test('spatial mode sets the gain from distance to the listener', () => {
    const { controller, ctx, ws } = setup()
    controller.joinRoom('ABC234', 'd', 'Me')
    ws.receive({ type: 'welcome', memberId: 'me', serverTime: t, state: room() })
    ws.receive({ type: 'state', state: room({ spatial: { enabled: true, listener: { x: 0.5, y: 0.5 }, positions: { me: { x: 0.5, y: 0.1 } } } }) })
    expect(ctx.gains[0]!.gain.calls.at(-1)![1]).toBeCloseTo(0.5, 6)
    ws.receive({ type: 'state', state: room() })
    expect(ctx.gains[0]!.gain.calls.at(-1)![1]).toBe(1)
    controller.dispose()
  })

  test('drift over 25 ms is corrected', async () => {
    const { controller, ctx, ws } = setup()
    controller.joinRoom('ABC234', 'd', 'Me')
    ws.receive({ type: 'welcome', memberId: 'me', serverTime: t, state: room({ play: { status: 'playing', trackId: 't1', positionSec: 0, startAtServerTime: t } }) })
    await flush()
    const before = ctx.sources.filter((s) => s.started).length
    // The audio clock runs 100 ms ahead of where the server says we should be.
    t += 1000
    ctx.currentTime = 11.1
    await vi.advanceTimersByTimeAsync(1000)
    expect(ctx.sources.filter((s) => s.started).length).toBe(before + 1)
    controller.dispose()
  })

  test('playback waits for the clock to be synced', async () => {
    const { controller, ctx, ws, sync } = setup(okFetch, { synced: false })
    controller.joinRoom('ABC234', 'd', 'Me')
    ws.receive({ type: 'welcome', memberId: 'me', serverTime: t, state: room({ play: { status: 'playing', trackId: 't1', positionSec: 0, startAtServerTime: t + 1000 } }) })
    await flush()
    expect(ctx.sources.filter((s) => s.started)).toHaveLength(0)
    sync()
    await flush()
    expect(ctx.sources.filter((s) => s.started)).toHaveLength(1)
    controller.dispose()
  })

  test('removing the playing track (scheduled stop) silences the device', async () => {
    const { controller, ctx, ws } = setup()
    controller.joinRoom('ABC234', 'd', 'Me')
    ws.receive({ type: 'welcome', memberId: 'me', serverTime: t, state: room({ play: { status: 'playing', trackId: 't1', positionSec: 0, startAtServerTime: t } }) })
    await flush()
    ws.receive({ type: 'scheduled', play: { status: 'stopped', trackId: null, positionSec: 0, startAtServerTime: null } })
    expect(ctx.sources.filter((s) => s.started).at(-1)!.stoppedAt).not.toBeNull()
    controller.dispose()
  })

  test('ROOM_NOT_FOUND marks the room as ended', () => {
    const { controller, ws, store } = setup()
    controller.joinRoom('ZZZZZZ', 'd', 'Me')
    ws.receive({ type: 'error', code: 'ROOM_NOT_FOUND', message: 'gone' })
    expect(store.getState().ended).toBe(true)
    controller.dispose()
  })

  test('reactions are queued in the store', () => {
    const { controller, ws, store } = setup()
    controller.joinRoom('ABC234', 'd', 'Me')
    ws.receive({ type: 'reaction', memberId: 'x', emoji: '🔥' })
    expect(store.getState().reactions.map((r) => r.emoji)).toEqual(['🔥'])
    controller.dispose()
  })
})
