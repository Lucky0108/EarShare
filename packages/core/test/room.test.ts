import { describe, expect, test } from 'vitest'
import { createRoom, reduce, canPerform } from '../src/room'
import type { Member, RoomState, Track, PlayState } from '../src/protocol'

const m = (id: string, joinedAt: number, connected = true): Member => ({ id, deviceId: `d-${id}`, name: id, joinedAt, connected })
const track = (id: string): Track => ({ id, title: id, url: `u/${id}`, addedBy: 'host', sizeBytes: 1 })

function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object') {
    Object.values(o).forEach(deepFreeze)
    Object.freeze(o)
  }
  return o
}

function roomWith(...guests: Member[]): RoomState {
  let s = createRoom('ABC234', m('host', 1))
  for (const g of guests) s = reduce(s, { type: 'memberJoined', member: g })
  return s
}

describe('createRoom', () => {
  test('puts the host in members and makes them host', () => {
    const s = createRoom('ABC234', m('host', 1))
    expect(s.hostId).toBe('host')
    expect(s.members.map((x) => x.id)).toEqual(['host'])
    expect(s.mode).toBe('everyone')
    expect(s.play.status).toBe('stopped')
    expect(s.spatial.positions.host).toBeDefined()
  })
})

describe('permissions', () => {
  test('guest in host mode can only chat', () => {
    const s = reduce(roomWith(m('g', 2)), { type: 'setMode', mode: 'host' })
    for (const cap of ['playback', 'upload', 'queue', 'spatial', 'admin'] as const) expect(canPerform(s, 'g', cap)).toBe(false)
    expect(canPerform(s, 'g', 'chat')).toBe(true)
    expect(canPerform(s, 'host', 'playback')).toBe(true)
  })
  test('guest in everyone mode can control playback but not admin', () => {
    const s = roomWith(m('g', 2))
    expect(canPerform(s, 'g', 'playback')).toBe(true)
    expect(canPerform(s, 'g', 'upload')).toBe(true)
    expect(canPerform(s, 'g', 'admin')).toBe(false)
    expect(canPerform(s, 'host', 'admin')).toBe(true)
  })
  test('non-members can do nothing', () => {
    expect(canPerform(roomWith(), 'stranger', 'chat')).toBe(false)
  })
})

describe('reduce', () => {
  test('does not mutate its input', () => {
    const s = deepFreeze(roomWith(m('g', 2)))
    expect(() => reduce(s, { type: 'memberJoined', member: m('h', 3) })).not.toThrow()
    expect(() => reduce(s, { type: 'trackAdded', track: track('t1') })).not.toThrow()
    expect(() => reduce(s, { type: 'chat', message: { id: 'c', memberId: 'g', text: 'x', at: 1 } })).not.toThrow()
    expect(s.members).toHaveLength(2)
  })
  test('host leaving hands host to the earliest connected member', () => {
    let s = roomWith(m('late', 5), m('early', 3), m('offline', 2, false))
    s = reduce(s, { type: 'memberLeft', memberId: 'host' })
    expect(s.hostId).toBe('early')
    expect(s.members.find((x) => x.id === 'host')).toBeUndefined()
    expect(s.spatial.positions.host).toBeUndefined()
  })
  test('the 101st chat message drops the first', () => {
    let s = roomWith()
    for (let i = 0; i < 101; i++) s = reduce(s, { type: 'chat', message: { id: `c${i}`, memberId: 'host', text: 'x', at: i } })
    expect(s.chat).toHaveLength(100)
    expect(s.chat[0]!.id).toBe('c1')
  })
  test('queueMove reorders the queue', () => {
    let s = roomWith()
    for (const id of ['a', 'b', 'c']) s = reduce(s, { type: 'trackAdded', track: track(id) })
    s = reduce(s, { type: 'queueMove', trackId: 'c', toIndex: 0 })
    expect(s.queue.map((t) => t.id)).toEqual(['c', 'a', 'b'])
  })
  test('removing the playing track stops playback', () => {
    let s = reduce(roomWith(), { type: 'trackAdded', track: track('a') })
    s = reduce(s, { type: 'playback', play: { status: 'playing', trackId: 'a', positionSec: 0, startAtServerTime: 1 } })
    s = reduce(s, { type: 'queueRemove', trackId: 'a' })
    expect(s.queue).toEqual([])
    expect(s.play).toEqual({ status: 'stopped', trackId: null, positionSec: 0, startAtServerTime: null })
  })
  test('later command replaces playback', () => {
    const first: PlayState = { status: 'playing', trackId: 'a', positionSec: 0, startAtServerTime: 10 }
    const second: PlayState = { status: 'playing', trackId: 'a', positionSec: 42, startAtServerTime: 20 }
    let s = reduce(roomWith(), { type: 'playback', play: first })
    s = reduce(s, { type: 'playback', play: second })
    expect(s.play).toEqual(second)
  })
  test('joining lays every member out on the room map', () => {
    const s = roomWith(m('g', 2), m('h', 3))
    expect(Object.keys(s.spatial.positions).sort()).toEqual(['g', 'h', 'host'])
  })
  test('transferHost to a member changes host; to a stranger is ignored', () => {
    let s = roomWith(m('g', 2))
    s = reduce(s, { type: 'transferHost', memberId: 'nobody' })
    expect(s.hostId).toBe('host')
    s = reduce(s, { type: 'transferHost', memberId: 'g' })
    expect(s.hostId).toBe('g')
  })
  test('memberConnection, rename and sync update the member', () => {
    let s = roomWith(m('g', 2))
    s = reduce(s, { type: 'memberConnection', memberId: 'g', connected: false })
    s = reduce(s, { type: 'rename', memberId: 'g', name: 'Neon Owl' })
    s = reduce(s, { type: 'sync', memberId: 'g', quality: 'ok', rtt: 90 })
    expect(s.members[1]).toMatchObject({ connected: false, name: 'Neon Owl', quality: 'ok', rtt: 90 })
  })
  test('spatial updates listener, device position and enabled flag', () => {
    let s = roomWith(m('g', 2))
    s = reduce(s, { type: 'spatial', listener: { x: 0.1, y: 0.2 }, device: { memberId: 'g', pos: { x: 0.9, y: 0.9 } }, enabled: true })
    expect(s.spatial.listener).toEqual({ x: 0.1, y: 0.2 })
    expect(s.spatial.positions.g).toEqual({ x: 0.9, y: 0.9 })
    expect(s.spatial.enabled).toBe(true)
  })
})

describe('imports', () => {
  const entry = (id: string) => ({ id, source: 'youtube' as const, mediaId: 'dQw4w9WgXcQ', title: null, addedBy: 'host', status: 'waiting' as const, error: null, startedAt: 1 })

  test('a new room has no imports', () => {
    expect(createRoom('ABC234', m('host', 1)).imports).toEqual([])
  })

  test('importAdded appends an entry', () => {
    const s = reduce(roomWith(), { type: 'importAdded', entry: entry('i1') })
    expect(s.imports.map((i) => i.id)).toEqual(['i1'])
  })

  test('importUpdated patches only the matching entry', () => {
    let s = reduce(roomWith(), { type: 'importAdded', entry: entry('i1') })
    s = reduce(s, { type: 'importAdded', entry: entry('i2') })
    s = reduce(s, { type: 'importUpdated', id: 'i2', patch: { status: 'fetching', title: 'Song' } })
    expect(s.imports[0]).toEqual(entry('i1'))
    expect(s.imports[1]).toMatchObject({ id: 'i2', status: 'fetching', title: 'Song' })
  })

  test('importRemoved drops the entry and leaves the queue alone', () => {
    let s = reduce(roomWith(), { type: 'trackAdded', track: track('t1') })
    s = reduce(s, { type: 'importAdded', entry: entry('i1') })
    s = reduce(s, { type: 'importRemoved', id: 'i1' })
    expect(s.imports).toEqual([])
    expect(s.queue.map((t) => t.id)).toEqual(['t1'])
  })
})
