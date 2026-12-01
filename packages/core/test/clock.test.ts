import { describe, expect, test } from 'vitest'
import { clockSample, ClockEstimator } from '../src/clock'

describe('clockSample', () => {
  test('computes offset and rtt from four timestamps', () => {
    expect(clockSample(1000, 1550, 1551, 1101)).toEqual({ offset: 500, rtt: 100 })
  })
})

describe('ClockEstimator', () => {
  test('prefers low-rtt samples over skewed high-rtt ones', () => {
    const e = new ClockEstimator()
    for (let i = 0; i < 10; i++) e.add({ offset: 500 + (i % 3) - 1, rtt: 20 })
    for (let i = 0; i < 10; i++) e.add({ offset: 560, rtt: 300 })
    expect(Math.abs(e.offset() - 500)).toBeLessThanOrEqual(1)
  })
  test('drops the oldest sample after the window fills', () => {
    const e = new ClockEstimator(20)
    e.add({ offset: 9999, rtt: 1 })
    for (let i = 0; i < 20; i++) e.add({ offset: 100, rtt: 50 })
    expect(e.offset()).toBe(100)
    expect(e.size).toBe(20)
  })
  test('is not ready until 5 samples', () => {
    const e = new ClockEstimator()
    for (let i = 0; i < 4; i++) e.add({ offset: 0, rtt: 10 })
    expect(e.ready).toBe(false)
    e.add({ offset: 0, rtt: 10 })
    expect(e.ready).toBe(true)
  })
  test('rtt is the median of the window', () => {
    const e = new ClockEstimator()
    ;[10, 20, 30, 40, 500].forEach((rtt) => e.add({ offset: 0, rtt }))
    expect(e.rtt()).toBe(30)
  })
  test('quality is poor when rtt is high', () => {
    const e = new ClockEstimator()
    for (let i = 0; i < 10; i++) e.add({ offset: 0, rtt: 400 })
    expect(e.quality()).toBe('poor')
  })
  test('quality is good with low rtt and low jitter', () => {
    const e = new ClockEstimator()
    for (let i = 0; i < 10; i++) e.add({ offset: 100 + (i % 2), rtt: 30 })
    expect(e.quality()).toBe('good')
  })
  test('quality is poor when offsets jitter widely', () => {
    const e = new ClockEstimator()
    for (let i = 0; i < 12; i++) e.add({ offset: i % 2 ? 0 : 60, rtt: 30 })
    expect(e.quality()).toBe('poor')
  })
  test('offset of empty estimator is 0', () => {
    expect(new ClockEstimator().offset()).toBe(0)
  })
})

import { qualityFor } from '../src/clock'
describe('qualityFor', () => {
  test('matches estimator thresholds', () => {
    expect(qualityFor(30, 1)).toBe('good')
    expect(qualityFor(120, 1)).toBe('ok')
    expect(qualityFor(300, 1)).toBe('poor')
    expect(qualityFor(30, 25)).toBe('poor')
  })
})
