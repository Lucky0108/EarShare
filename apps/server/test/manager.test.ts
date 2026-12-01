import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { RoomManager } from '../src/rooms/manager'
import type { Storage } from '../src/storage'

function fakeStorage() {
  const deleted: string[] = []
  const storage: Storage = {
    createUpload: async () => ({ uploadUrl: '', method: 'PUT', headers: {} }),
    stat: async () => null,
    publicUrl: async (k) => k,
    deletePrefix: async (p) => { deleted.push(p) },
    putFile: async () => ({ sizeBytes: 0 }),
  }
  return { storage, deleted }
}

describe('RoomManager', () => {
  let mgr: RoomManager
  let deleted: string[]
  beforeEach(() => {
    vi.useFakeTimers()
    const f = fakeStorage()
    deleted = f.deleted
    mgr = new RoomManager(f.storage)
  })
  afterEach(() => {
    mgr.dispose()
    vi.useRealTimers()
  })

  test('create makes a room the creator hosts, retrievable by code', () => {
    const { member, state } = mgr.create('dev-a', 'Amber Otter')
    expect(state.code).toMatch(/^[A-Z2-9]{6}$/)
    expect(state.hostId).toBe(member.id)
    expect(mgr.get(state.code)).toEqual(state)
  })

  test('connect to an unknown room returns undefined', () => {
    expect(mgr.connect('ZZZZZZ', 'dev-a', 'x')).toBeUndefined()
  })

  test('connect adds a new member', () => {
    const { state } = mgr.create('dev-a', 'A')
    const res = mgr.connect(state.code, 'dev-b', 'B')!
    expect(res.reconnected).toBe(false)
    expect(res.state.members).toHaveLength(2)
  })

  test('reconnect within grace keeps host', () => {
    const { member: host, state } = mgr.create('dev-a', 'A')
    mgr.connect(state.code, 'dev-b', 'B')
    mgr.disconnect(state.code, host.id)
    expect(mgr.get(state.code)!.members.find((m) => m.id === host.id)!.connected).toBe(false)
    vi.advanceTimersByTime(10_000)
    const res = mgr.connect(state.code, 'dev-a', 'A')!
    expect(res.reconnected).toBe(true)
    expect(res.member.id).toBe(host.id)
    vi.advanceTimersByTime(10_000)
    expect(mgr.get(state.code)!.hostId).toBe(host.id)
    expect(mgr.get(state.code)!.members.find((m) => m.id === host.id)!.connected).toBe(true)
  })

  test('grace expiry transfers host', () => {
    const { member: host, state } = mgr.create('dev-a', 'A')
    const { member: guest } = mgr.connect(state.code, 'dev-b', 'B')!
    mgr.disconnect(state.code, host.id)
    vi.advanceTimersByTime(15_000)
    const s = mgr.get(state.code)!
    expect(s.hostId).toBe(guest.id)
    expect(s.members.map((m) => m.id)).toEqual([guest.id])
  })

  test('empty room is deleted after 10 minutes along with its files', () => {
    const { member, state } = mgr.create('dev-a', 'A')
    mgr.disconnect(state.code, member.id)
    vi.advanceTimersByTime(15_000)
    expect(mgr.get(state.code)).toBeDefined()
    vi.advanceTimersByTime(10 * 60_000)
    expect(mgr.get(state.code)).toBeUndefined()
    expect(deleted).toEqual([`rooms/${state.code}/`])
  })

  test('a join at 9 minutes cancels deletion', () => {
    const { member, state } = mgr.create('dev-a', 'A')
    mgr.disconnect(state.code, member.id)
    vi.advanceTimersByTime(15_000 + 9 * 60_000)
    mgr.connect(state.code, 'dev-b', 'B')
    vi.advanceTimersByTime(5 * 60_000)
    expect(mgr.get(state.code)).toBeDefined()
    expect(deleted).toEqual([])
  })

  test('new codes avoid live rooms', () => {
    const codes = ['AAAAAA', 'AAAAAA', 'BBBBBB']
    const m2 = new RoomManager(fakeStorage().storage, { codeFactory: () => codes.shift()! })
    expect(m2.create('a', 'A').state.code).toBe('AAAAAA')
    expect(m2.create('b', 'B').state.code).toBe('BBBBBB')
    m2.dispose()
  })

  test('apply runs the reducer and notifies listeners', () => {
    const { state } = mgr.create('dev-a', 'A')
    const seen: string[] = []
    mgr.onChange((code, s) => seen.push(`${code}:${s.mode}`))
    mgr.apply(state.code, { type: 'setMode', mode: 'host' })
    expect(seen).toEqual([`${state.code}:host`])
  })

  test('onExpire fires once when an empty room expires', () => {
    const { member, state } = mgr.create('dev-a', 'A')
    const expired: string[] = []
    mgr.onExpire((code) => expired.push(code))
    mgr.disconnect(state.code, member.id)
    vi.advanceTimersByTime(15_000 + 10 * 60_000 + 1)
    expect(expired).toEqual([state.code])
    expect(mgr.get(state.code)).toBeUndefined()
  })

  test('onExpire does not fire when someone rejoins first', () => {
    const { member, state } = mgr.create('dev-a', 'A')
    const expired: string[] = []
    mgr.onExpire((code) => expired.push(code))
    mgr.disconnect(state.code, member.id)
    vi.advanceTimersByTime(15_000 + 60_000)
    mgr.connect(state.code, 'dev-b', 'B')
    vi.advanceTimersByTime(10 * 60_000)
    expect(expired).toEqual([])
  })
})
