import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import WebSocket from 'ws'
import { parseServerMessage, type ClientMessage, type ServerMessage } from '@earshare/core'

export class TestClient {
  readonly messages: ServerMessage[] = []
  private waiters: Array<{ pred: (m: ServerMessage) => boolean; resolve: (m: ServerMessage) => void }> = []
  constructor(readonly ws: WebSocket) {
    ws.on('message', (data) => {
      const msg = parseServerMessage(data.toString())
      if (!msg) throw new Error(`Unparseable server message: ${data}`)
      this.messages.push(msg)
      this.waiters = this.waiters.filter((w) => (w.pred(msg) ? (w.resolve(msg), false) : true))
    })
  }
  static async connect(url: string) {
    const ws = new WebSocket(url)
    const c = new TestClient(ws)
    await new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej) })
    return c
  }
  send(msg: ClientMessage | Record<string, unknown>) { this.ws.send(JSON.stringify(msg)) }
  sendRaw(raw: string) { this.ws.send(raw) }
  next<T extends ServerMessage['type']>(type: T, pred: (m: Extract<ServerMessage, { type: T }>) => boolean = () => true, timeoutMs = 2000) {
    return new Promise<Extract<ServerMessage, { type: T }>>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timed out waiting for ${type}`)), timeoutMs)
      this.waiters.push({
        pred: (m) => m.type === type && pred(m as Extract<ServerMessage, { type: T }>),
        resolve: (m) => { clearTimeout(timer); resolve(m as Extract<ServerMessage, { type: T }>) },
      })
    })
  }
  close() { this.ws.close() }
}

export async function listen(server: Server): Promise<string> {
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  return `ws://127.0.0.1:${(server.address() as AddressInfo).port}/ws`
}

export { createServer }
