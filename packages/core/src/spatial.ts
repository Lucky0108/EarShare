import type { Point } from './protocol'

export const DEFAULT_FALLOFF = 0.8
export const DEFAULT_FLOOR = 0.05

/** Volume for a device given its distance from the virtual listener. */
export function gainFor(device: Point, listener: Point, falloff = DEFAULT_FALLOFF, floor = DEFAULT_FLOOR): number {
  const distance = Math.hypot(device.x - listener.x, device.y - listener.y)
  return Math.min(1, Math.max(floor, 1 - distance / falloff))
}

/** n evenly spaced points on a circle centred in the unit square, starting at the top. */
export function circlePositions(n: number): Point[] {
  const radius = 0.35
  return Array.from({ length: n }, (_, i) => {
    const angle = -Math.PI / 2 + (2 * Math.PI * i) / n
    return { x: 0.5 + radius * Math.cos(angle), y: 0.5 + radius * Math.sin(angle) }
  })
}
