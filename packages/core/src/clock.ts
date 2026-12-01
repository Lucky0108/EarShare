import type { Quality } from './protocol'

export interface ClockSample {
  offset: number
  rtt: number
}

/**
 * One request/response exchange. t0/t3 are client clock readings at send and
 * receive; t1/t2 are server clock readings at receive and send.
 * offset is "server clock minus client clock".
 */
export function clockSample(t0: number, t1: number, t2: number, t3: number): ClockSample {
  return {
    offset: ((t1 - t0) + (t2 - t3)) / 2,
    rtt: (t3 - t0) - (t2 - t1),
  }
}

function median(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? (sorted[mid] as number) : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2
}

export const MIN_READY_SAMPLES = 5

/**
 * Rolling estimate of the server clock offset. Samples with the lowest
 * round-trip time are the least distorted by queueing delay, so the estimate
 * uses only the fastest third of the window.
 */
export class ClockEstimator {
  private samples: ClockSample[] = []

  constructor(private readonly windowSize = 20) {}

  add(sample: ClockSample): void {
    this.samples.push(sample)
    if (this.samples.length > this.windowSize) this.samples.shift()
  }

  get size(): number {
    return this.samples.length
  }

  get ready(): boolean {
    return this.samples.length >= MIN_READY_SAMPLES
  }

  private best(): ClockSample[] {
    const sorted = [...this.samples].sort((a, b) => a.rtt - b.rtt)
    return sorted.slice(0, Math.ceil(sorted.length / 3))
  }

  offset(): number {
    return median(this.best().map((s) => s.offset))
  }

  rtt(): number {
    return median(this.samples.map((s) => s.rtt))
  }

  jitter(): number {
    const offsets = this.best().map((s) => s.offset)
    if (offsets.length < 2) return 0
    const mean = offsets.reduce((a, b) => a + b, 0) / offsets.length
    return Math.sqrt(offsets.reduce((a, b) => a + (b - mean) ** 2, 0) / offsets.length)
  }

  quality(): Quality {
    return qualityFor(this.rtt(), this.jitter())
  }
}

export function qualityFor(rtt: number, jitter: number): Quality {
  if (rtt > 250 || jitter > 20) return 'poor'
  if (rtt < 80 && jitter < 5) return 'good'
  return 'ok'
}
