import { vi } from 'vitest'
import type { RoomState } from '@earshare/core'
import { RoomController } from '@/lib/room-controller'
import { createRoomStore } from '@/store/room'
import { RoomProvider } from '@/components/room/RoomContext'
import { FakeAudioContext, FakeWebSocket, okFetch } from './fakes'

export function roomState(over: Partial<RoomState> = {}): RoomState {
  return {
    code: 'ABC234', hostId: 'host', mode: 'everyone',
    members: [
      { id: 'host', deviceId: 'dh', name: 'Host Person', joinedAt: 1, connected: true },
      { id: 'me', deviceId: 'd', name: 'Velvet Otter', joinedAt: 2, connected: true, quality: 'good', rtt: 12 },
    ],
    queue: [
      { id: 't1', title: 'Summer Demo', url: 'https://f/t1', addedBy: 'host', sizeBytes: 1, durationSec: 201 },
      { id: 't2', title: 'Rooftop Session', url: 'https://f/t2', addedBy: 'me', sizeBytes: 1, durationSec: 242 },
    ],
    play: { status: 'stopped', trackId: null, positionSec: 0, startAtServerTime: null },
    spatial: { enabled: true, listener: { x: 0.5, y: 0.5 }, positions: { host: { x: 0.5, y: 0.15 }, me: { x: 0.8, y: 0.6 } } },
    chat: [],
    imports: [],
    ...over,
  }
}

export function mountRoom(state: RoomState = roomState(), opts: { importsEnabled?: boolean } = {}) {
  FakeWebSocket.instances = []
  const ctx = new FakeAudioContext()
  const store = createRoomStore()
  const controller = new RoomController({
    serverUrl: 'http://server', store, now: () => 1000,
    WebSocketImpl: FakeWebSocket as unknown as typeof WebSocket,
    audioContext: ctx as unknown as AudioContext, fetchImpl: okFetch,
  })
  const ws = FakeWebSocket.instances.at(-1)!
  ws.open()
  for (let i = 0; i < 5; i++) ws.receive({ type: 'pong', t0: 1000, t1: 1000, t2: 1000 })
  controller.joinRoom(state.code, 'd', 'Velvet Otter')
  ws.receive({ type: 'welcome', memberId: 'me', state, serverTime: 1000 })
  const sent = () => ws.sent.map((d) => JSON.parse(d)).filter((m) => m.type !== 'ping')
  const wrap = (ui: React.ReactNode) => <RoomProvider controller={controller} store={store} importsEnabled={opts.importsEnabled}>{ui}</RoomProvider>
  const cleanup = () => controller.dispose()
  return { ctx, store, controller, ws, sent, wrap, cleanup, spy: vi.fn() }
}
