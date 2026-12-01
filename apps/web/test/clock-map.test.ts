import { describe, expect, test } from 'vitest'
import { serverToAudioTime } from '@/lib/audio/clock-map'

describe('serverToAudioTime', () => {
  test('converts a server instant to the audio clock', () => {
    expect(serverToAudioTime(11000, 1000, 9000, 5, 0.02)).toBeCloseTo(5.98, 6)
  })
  test('defaults output latency to zero', () => {
    expect(serverToAudioTime(2000, 0, 1000, 10)).toBeCloseTo(11, 6)
  })
})

import { audioToServerTime } from '@/lib/audio/clock-map'
describe('audioToServerTime', () => {
  test('is the inverse of serverToAudioTime', () => {
    const audio = serverToAudioTime(11000, 1000, 9000, 5, 0.02)
    expect(audioToServerTime(audio, 1000, 9000, 5, 0.02)).toBeCloseTo(11000, 6)
  })
})
