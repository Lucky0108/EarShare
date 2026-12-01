export class FakeParam {
  value = 1
  calls: Array<[string, number, number?]> = []
  cancelScheduledValues(t: number) { this.calls.push(['cancel', t]) }
  setValueAtTime(v: number, t: number) { this.calls.push(['set', v, t]); this.value = v }
  linearRampToValueAtTime(v: number, t: number) { this.calls.push(['ramp', v, t]); this.value = v }
}

export class FakeSource {
  buffer: unknown = null
  started: [number, number] | null = null
  stoppedAt: number | null = null
  onended: (() => void) | null = null
  connect() {}
  disconnect() {}
  start(when: number, offset: number) { this.started = [when, offset] }
  stop(when = 0) { this.stoppedAt = when }
}

export class FakeAudioContext {
  currentTime = 10
  state: 'suspended' | 'running' = 'suspended'
  destination = {}
  sources: FakeSource[] = []
  gains: Array<{ gain: FakeParam; connect: () => void }> = []
  decodeFails = false
  createGain() { const g = { gain: new FakeParam(), connect() {} }; this.gains.push(g); return g }
  createBufferSource() { const s = new FakeSource(); this.sources.push(s); return s }
  createBuffer() { return { duration: 0.01 } }
  async resume() { this.state = 'running' }
  async decodeAudioData(_buf: ArrayBuffer) {
    if (this.decodeFails) throw new Error('bad format')
    return { duration: 200 }
  }
}

export const okFetch = (async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) })) as unknown as typeof fetch

export class FakeWebSocket {
  static instances: FakeWebSocket[] = []
  static OPEN = 1
  readonly OPEN = 1
  readyState = 0
  sent: string[] = []
  onopen: (() => void) | null = null
  onclose: (() => void) | null = null
  onmessage: ((e: { data: string }) => void) | null = null
  onerror: (() => void) | null = null
  constructor(readonly url: string) { FakeWebSocket.instances.push(this) }
  send(data: string) { this.sent.push(data) }
  close() { this.readyState = 3; this.onclose?.() }
  open() { this.readyState = 1; this.onopen?.() }
  receive(msg: unknown) { this.onmessage?.({ data: JSON.stringify(msg) }) }
  drop() { this.readyState = 3; this.onclose?.() }
}
