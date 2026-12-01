import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { ReconnectingSocket } from '@/lib/socket'
import { FakeWebSocket } from './fakes'

const Impl = FakeWebSocket as unknown as typeof WebSocket

beforeEach(() => { vi.useFakeTimers(); FakeWebSocket.instances = [] })
afterEach(() => vi.useRealTimers())

describe('ReconnectingSocket', () => {
  test('sends the hello message on open', () => {
    const s = new ReconnectingSocket('ws://x/ws', Impl)
    s.setHello({ type: 'join', roomCode: 'ABC234', deviceId: 'd', name: 'n' })
    FakeWebSocket.instances[0]!.open()
    expect(FakeWebSocket.instances[0]!.sent.map((d) => JSON.parse(d).type)).toEqual(['join'])
  })

  test('dispatches parsed server messages by type', () => {
    const s = new ReconnectingSocket('ws://x/ws', Impl)
    const seen: number[] = []
    s.on('pong', (m) => seen.push(m.t0))
    FakeWebSocket.instances[0]!.open()
    FakeWebSocket.instances[0]!.receive({ type: 'pong', t0: 5, t1: 6, t2: 7 })
    FakeWebSocket.instances[0]!.receive({ type: 'garbage' })
    expect(seen).toEqual([5])
  })

  test('reconnects with backoff after close and re-sends the hello', () => {
    const s = new ReconnectingSocket('ws://x/ws', Impl)
    const statuses: string[] = []
    s.onStatus((st) => statuses.push(st))
    s.setHello({ type: 'join', roomCode: 'ABC234', deviceId: 'd', name: 'n' })
    FakeWebSocket.instances[0]!.open()
    FakeWebSocket.instances[0]!.drop()
    expect(statuses.at(-1)).toBe('reconnecting')
    vi.advanceTimersByTime(499)
    expect(FakeWebSocket.instances).toHaveLength(1)
    vi.advanceTimersByTime(1)
    expect(FakeWebSocket.instances).toHaveLength(2)
    FakeWebSocket.instances[1]!.open()
    expect(statuses.at(-1)).toBe('open')
    expect(JSON.parse(FakeWebSocket.instances[1]!.sent[0]!).type).toBe('join')
  })

  test('backoff doubles up to 8 s', () => {
    new ReconnectingSocket('ws://x/ws', Impl)
    for (let i = 0; i < 6; i++) {
      FakeWebSocket.instances.at(-1)!.drop()
      vi.advanceTimersByTime(8000)
    }
    expect(FakeWebSocket.instances).toHaveLength(7)
  })

  test('send drops messages while disconnected', () => {
    const s = new ReconnectingSocket('ws://x/ws', Impl)
    expect(s.send({ type: 'ping', t0: 1 })).toBe(false)
    FakeWebSocket.instances[0]!.open()
    expect(s.send({ type: 'ping', t0: 1 })).toBe(true)
  })

  test('a silent connection is dropped and reconnected', () => {
    const s = new ReconnectingSocket('ws://x/ws', Impl)
    FakeWebSocket.instances[0]!.open()
    vi.advanceTimersByTime(5000)
    FakeWebSocket.instances[0]!.receive({ type: 'pong', t0: 1, t1: 1, t2: 1 })
    vi.advanceTimersByTime(10_000)
    expect(s.status).toBe('open')
    vi.advanceTimersByTime(5_000)
    expect(s.status).toBe('reconnecting')
    vi.advanceTimersByTime(500)
    expect(FakeWebSocket.instances).toHaveLength(2)
  })

  test('close stops reconnecting', () => {
    const s = new ReconnectingSocket('ws://x/ws', Impl)
    FakeWebSocket.instances[0]!.open()
    s.close()
    vi.advanceTimersByTime(20000)
    expect(FakeWebSocket.instances).toHaveLength(1)
  })
})
