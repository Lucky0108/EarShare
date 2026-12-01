import { describe, expect, test } from 'vitest'
import { parseClientMessage, parseServerMessage, type ServerMessage, type RoomState } from '../src/protocol'

const room: RoomState = {
  code: 'ABC234', hostId: 'm1', mode: 'everyone',
  members: [{ id: 'm1', deviceId: 'd1', name: 'Velvet Otter', joinedAt: 1, connected: true }],
  queue: [{ id: 't1', title: 'Song', url: 'https://x/y', addedBy: 'm1', sizeBytes: 10 }],
  play: { status: 'stopped', trackId: null, positionSec: 0, startAtServerTime: null },
  spatial: { enabled: false, listener: { x: 0.5, y: 0.5 }, positions: { m1: { x: 0.5, y: 0.15 } } },
  chat: [],
  imports: [],
}

describe('parseClientMessage', () => {
  test('accepts a valid join', () => {
    expect(parseClientMessage(JSON.stringify({ type: 'join', roomCode: 'ABC234', deviceId: 'd1', name: 'Velvet Otter' })))
      .toEqual({ type: 'join', roomCode: 'ABC234', deviceId: 'd1', name: 'Velvet Otter' })
  })
  test('rejects chat over 500 chars', () => {
    expect(parseClientMessage(JSON.stringify({ type: 'chat', text: 'a'.repeat(501) }))).toBeNull()
  })
  test('accepts chat at exactly 500 chars', () => {
    expect(parseClientMessage(JSON.stringify({ type: 'chat', text: 'a'.repeat(500) }))).not.toBeNull()
  })
  test('rejects spatial point outside the unit square', () => {
    expect(parseClientMessage(JSON.stringify({ type: 'spatial', listener: { x: 1.2, y: 0.5 } }))).toBeNull()
  })
  test('rejects invalid JSON', () => {
    expect(parseClientMessage('{not json')).toBeNull()
  })
  test('rejects unknown type', () => {
    expect(parseClientMessage(JSON.stringify({ type: 'nope' }))).toBeNull()
  })
  test('accepts playback commands', () => {
    expect(parseClientMessage(JSON.stringify({ type: 'command', cmd: { kind: 'seek', positionSec: 12 } }))).not.toBeNull()
    expect(parseClientMessage(JSON.stringify({ type: 'command', cmd: { kind: 'seek' } }))).toBeNull()
  })
})

describe('parseServerMessage', () => {
  const samples: ServerMessage[] = [
    { type: 'welcome', memberId: 'm1', state: room, serverTime: 123 },
    { type: 'pong', t0: 1, t1: 2, t2: 3 },
    { type: 'state', state: room },
    { type: 'scheduled', play: { status: 'playing', trackId: 't1', positionSec: 3, startAtServerTime: 999 } },
    { type: 'chat', message: { id: 'c1', memberId: 'm1', text: 'hi', at: 5 } },
    { type: 'reaction', memberId: 'm1', emoji: '🔥' },
    { type: 'error', code: 'ROOM_NOT_FOUND', message: 'No room' },
  ]
  test.each(samples.map((s) => [s.type, s]))('round-trips %s', (_t, msg) => {
    expect(parseServerMessage(JSON.stringify(msg))).toEqual(msg)
  })
})

describe('loading play state', () => {
  test('a loading play state is valid', () => {
    expect(parseServerMessage(JSON.stringify({ type: 'scheduled', play: { status: 'loading', trackId: 't1', positionSec: 0, startAtServerTime: null } }))).not.toBeNull()
  })
})

describe('import messages', () => {
  test('accepts import and importDismiss', () => {
    expect(parseClientMessage(JSON.stringify({ type: 'import', url: 'x' }))).toEqual({ type: 'import', url: 'x' })
    expect(parseClientMessage(JSON.stringify({ type: 'importDismiss', id: 'a' }))).toEqual({ type: 'importDismiss', id: 'a' })
  })

  test('rejects an overly long link', () => {
    expect(parseClientMessage(JSON.stringify({ type: 'import', url: 'x'.repeat(501) }))).toBeNull()
  })
})
