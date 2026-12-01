import type { PlayState } from './protocol'

export const MIN_LEAD_MS = 300
export const MAX_LEAD_MS = 1500

/** How far in the future to schedule a playback change so every device hears about it in time. */
export function computeLead(rtts: number[]): number {
  const worst = rtts.length ? Math.max(...rtts) : 0
  return Math.min(MAX_LEAD_MS, Math.max(MIN_LEAD_MS, 2 * worst))
}

/** Track position in seconds at the given server time. */
export function positionAt(play: PlayState, serverNow: number): number {
  if (play.status !== 'playing' || play.startAtServerTime === null) return play.positionSec
  const elapsed = Math.max(0, serverNow - play.startAtServerTime) / 1000
  return play.positionSec + elapsed
}
