import { ClockEstimator, clockSample } from '@earshare/core'
import type { ReconnectingSocket } from './socket'

const BURST_COUNT = 10
const BURST_SPACING_MS = 50
const STEADY_INTERVAL_MS = 3000
const REPORT_INTERVAL_MS = 10_000

export interface ClockHandle {
  /** The estimate in use. After a reconnect it stays the old one until the new one is ready. */
  readonly estimator: ClockEstimator
  readonly ready: boolean
  /** Runs fn once the clock is usable (immediately if it already is). */
  onReady(fn: () => void): void
  /** Client epoch ms. */
  clientNow(): number
  /** Best estimate of the server's clock right now, in ms. */
  serverNow(): number
  /** Throw away samples and re-measure quickly (after waking or reconnecting). */
  burst(): void
  stop(): void
}

const defaultNow = () => performance.timeOrigin + performance.now()

export function startClock(socket: ReconnectingSocket, opts: { now?: () => number } = {}): ClockHandle {
  const now = opts.now ?? defaultNow
  let estimator = new ClockEstimator()
  let fresh: ClockEstimator | null = null
  let waiting: Array<() => void> = []
  const flushReady = () => {
    const fns = waiting
    waiting = []
    fns.forEach((fn) => fn())
  }
  let burstTimer: ReturnType<typeof setInterval> | null = null
  let steadyTimer: ReturnType<typeof setInterval> | null = null

  const ping = () => socket.send({ type: 'ping', t0: now() })

  const report = () => {
    if (estimator.ready) socket.send({ type: 'syncReport', rtt: estimator.rtt(), jitter: estimator.jitter() })
  }

  const offPong = socket.on('pong', (m) => {
    const sample = clockSample(m.t0, m.t1, m.t2, now())
    if (fresh) {
      fresh.add(sample)
      if (fresh.ready) {
        estimator = fresh
        fresh = null
        report()
      }
      return
    }
    const wasReady = estimator.ready
    estimator.add(sample)
    if (!wasReady && estimator.ready) {
      report()
      flushReady()
    }
  })

  function burst() {
    if (burstTimer) clearInterval(burstTimer)
    if (steadyTimer) clearInterval(steadyTimer)
    let sent = 1
    ping()
    burstTimer = setInterval(() => {
      ping()
      if (++sent >= BURST_COUNT) {
        clearInterval(burstTimer!)
        burstTimer = null
        steadyTimer = setInterval(ping, STEADY_INTERVAL_MS)
      }
    }, BURST_SPACING_MS)
  }

  const reportTimer = setInterval(report, REPORT_INTERVAL_MS)

  const offOpen = socket.onOpen(() => {
    // Network paths change on reconnect: measure again, but keep using the old estimate meanwhile.
    if (estimator.ready) fresh = new ClockEstimator()
    burst()
  })

  burst()

  const handle: ClockHandle = {
    get estimator() {
      return estimator
    },
    get ready() {
      return estimator.ready
    },
    onReady(fn) {
      if (estimator.ready) fn()
      else waiting.push(fn)
    },
    clientNow: now,
    serverNow: () => now() + estimator.offset(),
    burst,
    stop() {
      offPong()
      offOpen()
      if (burstTimer) clearInterval(burstTimer)
      if (steadyTimer) clearInterval(steadyTimer)
      clearInterval(reportTimer)
    },
  }
  return handle
}
