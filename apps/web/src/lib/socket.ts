import { parseServerMessage, type ClientMessage, type ServerMessage } from '@earshare/core'

export type SocketStatus = 'connecting' | 'open' | 'reconnecting' | 'closed'
type Handler<T extends ServerMessage['type']> = (msg: Extract<ServerMessage, { type: T }>) => void

const MIN_DELAY_MS = 500
const MAX_DELAY_MS = 8000
const WATCHDOG_EVERY_MS = 5000
const SILENCE_LIMIT_MS = 12_000

/** A WebSocket that keeps reconnecting with backoff and re-introduces itself each time. */
export class ReconnectingSocket {
  private ws: WebSocket | null = null
  private hello: ClientMessage | null = null
  private delay = MIN_DELAY_MS
  private timer: ReturnType<typeof setTimeout> | null = null
  private closed = false
  private handlers = new Map<string, Set<(msg: ServerMessage) => void>>()
  private statusHandlers = new Set<(s: SocketStatus) => void>()
  private openHandlers = new Set<() => void>()
  private lastHeard = 0
  private readonly watchdog: ReturnType<typeof setInterval>
  status: SocketStatus = 'connecting'

  constructor(private readonly url: string, private readonly Impl: typeof WebSocket = WebSocket) {
    this.connect()
    // The clock pings every few seconds, so a long silence means the connection died without telling us.
    this.watchdog = setInterval(() => {
      if (this.ws && this.isOpen && Date.now() - this.lastHeard > SILENCE_LIMIT_MS) this.drop(this.ws)
    }, WATCHDOG_EVERY_MS)
  }

  setHello(msg: ClientMessage) {
    this.hello = msg
    if (this.isOpen) this.send(msg)
  }

  get isOpen(): boolean {
    return this.ws?.readyState === 1
  }


  send(msg: ClientMessage): boolean {
    if (!this.ws || !this.isOpen) return false
    this.ws.send(JSON.stringify(msg))
    return true
  }

  on<T extends ServerMessage['type']>(type: T, fn: Handler<T>): () => void {
    let set = this.handlers.get(type)
    if (!set) this.handlers.set(type, (set = new Set()))
    set.add(fn as (msg: ServerMessage) => void)
    return () => set!.delete(fn as (msg: ServerMessage) => void)
  }

  onStatus(fn: (s: SocketStatus) => void): () => void {
    this.statusHandlers.add(fn)
    return () => this.statusHandlers.delete(fn)
  }

  onOpen(fn: () => void): () => void {
    this.openHandlers.add(fn)
    return () => this.openHandlers.delete(fn)
  }

  close() {
    this.closed = true
    clearInterval(this.watchdog)
    if (this.timer) clearTimeout(this.timer)
    this.ws?.close()
    this.setStatus('closed')
  }

  private setStatus(s: SocketStatus) {
    this.status = s
    for (const fn of this.statusHandlers) fn(s)
  }

  private connect() {
    const ws = new this.Impl(this.url)
    this.ws = ws
    ws.onopen = () => {
      this.lastHeard = Date.now()
      this.delay = MIN_DELAY_MS
      this.setStatus('open')
      if (this.hello) this.send(this.hello)
      for (const fn of this.openHandlers) fn()
    }
    ws.onmessage = (e: MessageEvent) => {
      this.lastHeard = Date.now()
      const msg = parseServerMessage(String(e.data))
      if (!msg) return
      for (const fn of this.handlers.get(msg.type) ?? []) fn(msg)
    }
    ws.onclose = () => this.drop(ws)
  }

  private drop(ws: WebSocket) {
    if (this.ws !== ws || this.closed) return
    ws.onopen = ws.onmessage = ws.onclose = null
    try {
      ws.close()
    } catch {
      // Already closing.
    }
    this.ws = null
    this.setStatus('reconnecting')
    this.timer = setTimeout(() => this.connect(), this.delay)
    this.delay = Math.min(MAX_DELAY_MS, this.delay * 2)
  }
}
