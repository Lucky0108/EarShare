import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { startClock } from '@/lib/clock-client'
import { ReconnectingSocket } from '@/lib/socket'
import { FakeWebSocket } from './fakes'

beforeEach(() => { vi.useFakeTimers(); FakeWebSocket.instances = [] })
afterEach(() => vi.useRealTimers())

describe('startClock', () => {
  test('bursts 10 pings, estimates the offset and then pings every 3 s', () => {
    const socket = new ReconnectingSocket('ws://x/ws', FakeWebSocket as unknown as typeof WebSocket)
    const ws = FakeWebSocket.instances[0]!
    ws.open()
    let t = 1000
    const clock = startClock(socket, { now: () => t })
    // Answer every ping as a server 500 ms ahead with 20 ms of rtt.
    const answer = () => {
      for (const raw of ws.sent.splice(0)) {
        const m = JSON.parse(raw)
        if (m.type !== 'ping') continue
        t = m.t0 + 20
        ws.receive({ type: 'pong', t0: m.t0, t1: m.t0 + 510, t2: m.t0 + 510 })
      }
    }
    for (let i = 0; i < 10; i++) { answer(); vi.advanceTimersByTime(60) }
    answer()
    expect(clock.estimator.size).toBe(10)
    expect(clock.estimator.offset()).toBeCloseTo(500, 6)
    expect(clock.serverNow()).toBeCloseTo(t + 500, 6)
    const before = clock.estimator.size
    vi.advanceTimersByTime(3000)
    answer()
    expect(clock.estimator.size).toBe(before + 1)
    clock.stop()
  })

  test('reports sync quality to the server every 10 s once ready', () => {
    const socket = new ReconnectingSocket('ws://x/ws', FakeWebSocket as unknown as typeof WebSocket)
    const ws = FakeWebSocket.instances[0]!
    ws.open()
    const t = 0
    const clock = startClock(socket, { now: () => t })
    for (let i = 0; i < 6; i++) clock.estimator.add({ offset: 0, rtt: 30 })
    ws.sent.length = 0
    vi.advanceTimersByTime(10_000)
    expect(ws.sent.map((d) => JSON.parse(d)).filter((m) => m.type === 'syncReport')).toHaveLength(1)
    clock.stop()
  })
})

describe('first sync report', () => {
  test('is sent as soon as the estimator becomes ready', () => {
    const socket = new ReconnectingSocket('ws://x/ws', FakeWebSocket as unknown as typeof WebSocket)
    const ws = FakeWebSocket.instances[0]!
    ws.open()
    const clock = startClock(socket, { now: () => 0 })
    for (let i = 0; i < 5; i++) ws.receive({ type: 'pong', t0: 0, t1: 5, t2: 5 })
    expect(ws.sent.map((d) => JSON.parse(d)).filter((m) => m.type === 'syncReport')).toHaveLength(1)
    clock.stop()
  })
})

describe('reconnects', () => {
  test('keep the previous offset until the new estimate is ready', () => {
    const socket = new ReconnectingSocket('ws://x/ws', FakeWebSocket as unknown as typeof WebSocket)
    FakeWebSocket.instances[0]!.open()
    const clock = startClock(socket, { now: () => 0 })
    for (let i = 0; i < 6; i++) FakeWebSocket.instances[0]!.receive({ type: 'pong', t0: 0, t1: 300, t2: 300 })
    expect(clock.estimator.offset()).toBe(300)
    FakeWebSocket.instances[0]!.drop()
    vi.advanceTimersByTime(500)
    const ws2 = FakeWebSocket.instances[1]!
    ws2.open()
    ws2.receive({ type: 'pong', t0: 0, t1: 900, t2: 900 })
    expect(clock.ready).toBe(true)
    expect(clock.estimator.offset()).toBe(300)
    for (let i = 0; i < 5; i++) ws2.receive({ type: 'pong', t0: 0, t1: 900, t2: 900 })
    expect(clock.estimator.offset()).toBe(900)
    clock.stop()
  })

  test('onReady fires once the first estimate is usable', () => {
    const socket = new ReconnectingSocket('ws://x/ws', FakeWebSocket as unknown as typeof WebSocket)
    FakeWebSocket.instances[0]!.open()
    const clock = startClock(socket, { now: () => 0 })
    let fired = 0
    clock.onReady(() => fired++)
    expect(clock.ready).toBe(false)
    for (let i = 0; i < 5; i++) FakeWebSocket.instances[0]!.receive({ type: 'pong', t0: 0, t1: 1, t2: 1 })
    expect(fired).toBe(1)
    clock.onReady(() => fired++)
    expect(fired).toBe(2)
    clock.stop()
  })
})
