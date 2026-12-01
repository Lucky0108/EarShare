import { describe, expect, test } from 'vitest'
import { gainFor, circlePositions } from '../src/spatial'

describe('gainFor', () => {
  test('is 1 at the listener', () => expect(gainFor({ x: 0.3, y: 0.3 }, { x: 0.3, y: 0.3 })).toBe(1))
  test('bottoms out at the floor far away', () => expect(gainFor({ x: 0, y: 0 }, { x: 1, y: 1 })).toBe(0.05))
  test('decreases monotonically with distance', () => {
    const l = { x: 0, y: 0 }
    const gains = [0.1, 0.2, 0.4, 0.6].map((x) => gainFor({ x, y: 0 }, l))
    for (let i = 1; i < gains.length; i++) expect(gains[i]!).toBeLessThan(gains[i - 1]!)
  })
})

describe('circlePositions', () => {
  test('gives n distinct points inside the unit square', () => {
    const pts = circlePositions(4)
    expect(pts).toHaveLength(4)
    expect(new Set(pts.map((p) => `${p.x.toFixed(4)},${p.y.toFixed(4)}`)).size).toBe(4)
    for (const p of pts) {
      expect(p.x).toBeGreaterThanOrEqual(0); expect(p.x).toBeLessThanOrEqual(1)
      expect(p.y).toBeGreaterThanOrEqual(0); expect(p.y).toBeLessThanOrEqual(1)
    }
  })
  test('returns empty for 0', () => expect(circlePositions(0)).toEqual([]))
})
