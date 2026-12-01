import { ClockEstimator, clockSample } from '@musync/core'
import type { ReconnectingSocket } from './socket'

const BURST_COUNT = 10
const BURST_SPACING_MS = 50
const STEADY_INTERVAL_MS = 3000
const REPORT_INTERVAL_MS = 10_000

export interface ClockHandle {
  estimator: ClockEstimator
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
  let burstTimer: ReturnType<typeof setInterval> | null = null
  let steadyTimer: ReturnType<typeof setInterval> | null = null

  const ping = () => socket.send({ type: 'ping', t0: now() })

  const report = () => {
    if (estimator.ready) socket.send({ type: 'syncReport', rtt: estimator.rtt(), jitter: estimator.jitter() })
  }

  const offPong = socket.on('pong', (m) => {
    const wasReady = estimator.ready
    estimator.add(clockSample(m.t0, m.t1, m.t2, now()))
    if (!wasReady && estimator.ready) report()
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
    estimator = new ClockEstimator()
    handle.estimator = estimator
    burst()
  })

  burst()

  const handle: ClockHandle = {
    estimator,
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
