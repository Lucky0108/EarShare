const MAX_CACHED = 3
const GAIN_RAMP_SEC = 0.1

type LoadResult = 'ready' | 'failed'

/** Decodes tracks fully and plays them at exact AudioContext times. */
export class AudioEngine {
  private readonly gain: GainNode
  private readonly buffers = new Map<string, AudioBuffer>()
  private readonly loading = new Map<string, Promise<LoadResult>>()
  private source: AudioBufferSourceNode | null = null
  private startedAt = 0
  private startOffset = 0
  private playingTrack: string | null = null

  constructor(readonly ctx: AudioContext, private readonly fetchImpl: typeof fetch = (...a) => fetch(...a)) {
    this.gain = ctx.createGain()
    this.gain.connect(ctx.destination)
  }

  /** Must run inside a user gesture on iOS/Safari. */
  async unlock(): Promise<boolean> {
    try {
      await this.ctx.resume()
      const silent = this.ctx.createBufferSource()
      silent.buffer = this.ctx.createBuffer(1, 1, 22050)
      silent.connect(this.ctx.destination)
      silent.start(0, 0)
    } catch {
      // A failed unlock is reported through state below.
    }
    return this.ctx.state === 'running'
  }

  get unlocked(): boolean {
    return this.ctx.state === 'running'
  }

  isLoaded(trackId: string): boolean {
    return this.buffers.has(trackId)
  }

  load(trackId: string, url: string): Promise<LoadResult> {
    if (this.buffers.has(trackId)) {
      this.touch(trackId)
      return Promise.resolve('ready')
    }
    const inFlight = this.loading.get(trackId)
    if (inFlight) return inFlight
    const job = (async (): Promise<LoadResult> => {
      try {
        const res = await this.fetchImpl(url)
        if (!res.ok) return 'failed'
        const buffer = await this.ctx.decodeAudioData(await res.arrayBuffer())
        this.buffers.set(trackId, buffer)
        this.evict()
        return 'ready'
      } catch {
        return 'failed'
      } finally {
        this.loading.delete(trackId)
      }
    })()
    this.loading.set(trackId, job)
    return job
  }

  /** Plays trackId from positionSec at audio time atAudioTime. Late starts catch up. */
  scheduleStart(trackId: string, positionSec: number, atAudioTime: number): boolean {
    const buffer = this.buffers.get(trackId)
    if (!buffer) return false
    const now = this.ctx.currentTime
    let when = atAudioTime
    let offset = positionSec
    if (when < now) {
      offset += now - when
      when = now
    }
    if (offset >= buffer.duration) {
      this.stop()
      return false
    }
    // The old source keeps playing until the new one takes over, so re-syncs and seeks leave no gap.
    this.stop(when)
    const source = this.ctx.createBufferSource()
    source.buffer = buffer
    source.connect(this.gain)
    source.start(when, offset)
    this.source = source
    this.startedAt = when
    this.startOffset = offset
    this.playingTrack = trackId
    this.touch(trackId)
    return true
  }

  stop(atAudioTime?: number): void {
    if (!this.source) return
    try {
      this.source.stop(atAudioTime ?? 0)
    } catch {
      // Already stopped.
    }
    if (atAudioTime === undefined || atAudioTime <= this.ctx.currentTime) {
      this.source.disconnect()
      this.source = null
      this.playingTrack = null
    } else {
      const source = this.source
      source.onended = () => {
        source.disconnect()
        if (this.source === source) {
          this.source = null
          this.playingTrack = null
        }
      }
    }
  }

  get currentTrack(): string | null {
    return this.playingTrack
  }

  /** Seconds into the current track, or null when nothing is playing. */
  currentPosition(): number | null {
    if (!this.source) return null
    return this.startOffset + Math.max(0, this.ctx.currentTime - this.startedAt)
  }

  setGain(value: number): void {
    const now = this.ctx.currentTime
    const param = this.gain.gain
    param.cancelScheduledValues(now)
    param.setValueAtTime(param.value, now)
    param.linearRampToValueAtTime(value, now + GAIN_RAMP_SEC)
  }

  private touch(trackId: string) {
    const b = this.buffers.get(trackId)
    if (!b) return
    this.buffers.delete(trackId)
    this.buffers.set(trackId, b)
  }

  private evict() {
    for (const id of this.buffers.keys()) {
      if (this.buffers.size <= MAX_CACHED) break
      if (id !== this.playingTrack) this.buffers.delete(id)
    }
  }
}
