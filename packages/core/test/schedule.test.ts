import { describe, expect, test } from 'vitest'
import { computeLead, positionAt } from '../src/schedule'
import type { PlayState } from '../src/protocol'

describe('computeLead', () => {
  test('defaults to the 300 ms floor with no rtts', () => expect(computeLead([])).toBe(300))
  test('is twice the worst rtt', () => expect(computeLead([100, 400])).toBe(800))
  test('is capped at 1500 ms', () => expect(computeLead([2000])).toBe(1500))
  test('never drops below 300 ms', () => expect(computeLead([10])).toBe(300))
})

describe('positionAt', () => {
  const playing: PlayState = { status: 'playing', trackId: 't', positionSec: 10, startAtServerTime: 1000 }
  test('positionAt while playing advances with server time', () => {
    expect(positionAt(playing, 4000)).toBe(13)
  })
  test('holds the start position before the scheduled start', () => {
    expect(positionAt(playing, 500)).toBe(10)
  })
  test('returns the stored position when paused', () => {
    expect(positionAt({ ...playing, status: 'paused', startAtServerTime: null }, 9999)).toBe(10)
  })
})
