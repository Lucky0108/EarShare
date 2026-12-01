import { gainFor, positionAt, type ClientMessage, type PlayState, type PlaybackCommand, type Point, type RoomMode, type RoomState } from '@earshare/core'
import { AudioEngine } from './audio/engine'
import { audioToServerTime, serverToAudioTime } from './audio/clock-map'
import { startClock, type ClockHandle } from './clock-client'
import { ReconnectingSocket } from './socket'
import type { RoomStore } from '@/store/room'

const DRIFT_CHECK_MS = 1000
const DRIFT_LIMIT_SEC = 0.025
const RESYNC_LEAD_SEC = 0.05
const REACTION_TTL_MS = 2500

interface Options {
  serverUrl: string
  store: RoomStore
  now?: () => number
  WebSocketImpl?: typeof WebSocket
  audioContext?: AudioContext
  fetchImpl?: typeof fetch
}

export const wsUrlFor = (serverUrl: string) => `${serverUrl.replace(/^http/, 'ws').replace(/\/$/, '')}/ws`

/** Connects one browser tab to a room: keeps the clock synced and plays what the server schedules. */
export class RoomController {
  readonly socket: ReconnectingSocket
  readonly engine: AudioEngine
  readonly clock: ClockHandle
  private readonly store: RoomStore
  private play: PlayState | null = null
  private deviceId = ''
  private driftTimer: ReturnType<typeof setInterval>
  private reactionId = 0
  private wakeLock: { release(): Promise<void> } | null = null
  private readonly offVisibility: () => void

  constructor(opts: Options) {
    this.store = opts.store
    this.socket = new ReconnectingSocket(wsUrlFor(opts.serverUrl), opts.WebSocketImpl ?? WebSocket)
    this.engine = new AudioEngine(opts.audioContext ?? new AudioContext({ latencyHint: 'playback' }), opts.fetchImpl)
    this.clock = startClock(this.socket, { now: opts.now })

    this.socket.onStatus((connection) => this.store.setState({ connection }))
    this.socket.on('welcome', (m) => {
      this.store.setState({ memberId: m.memberId, error: null, ended: false })
      this.socket.setHello({ type: 'join', roomCode: m.state.code, deviceId: this.deviceId, name: this.myName(m.state, m.memberId) })
      this.onState(m.state)
      this.applyPlay(m.state.play)
    })
    this.socket.on('state', (m) => this.onState(m.state))
    this.socket.on('scheduled', (m) => this.applyPlay(m.play))
    this.socket.on('reaction', (m) => this.addReaction(m.memberId, m.emoji))
    this.socket.on('error', (m) => {
      this.store.setState({ error: { code: m.code, message: m.message } })
      if (m.code === 'ROOM_NOT_FOUND') {
        this.store.setState({ ended: true })
        this.socket.close()
      }
    })

    this.driftTimer = setInterval(() => this.checkDrift(), DRIFT_CHECK_MS)

    const onVisible = () => {
      if (typeof document === 'undefined' || document.visibilityState !== 'visible') return
      this.clock.burst()
      setTimeout(() => {
        if (this.play) this.applyPlay(this.play)
        this.updateWakeLock()
      }, 600)
    }
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible)
    this.offVisibility = () => typeof document !== 'undefined' && document.removeEventListener('visibilitychange', onVisible)
  }

  createRoom(deviceId: string, name: string) {
    this.deviceId = deviceId
    this.socket.setHello({ type: 'create', deviceId, name })
  }

  joinRoom(code: string, deviceId: string, name: string) {
    this.deviceId = deviceId
    this.socket.setHello({ type: 'join', roomCode: code.toUpperCase(), deviceId, name })
  }

  async unlockAudio(): Promise<boolean> {
    const ok = await this.engine.unlock()
    this.store.setState({ audioUnlocked: ok })
    if (ok && this.play) this.applyPlay(this.play)
    return ok
  }

  // Actions -----------------------------------------------------------------
  send = (msg: ClientMessage) => this.socket.send(msg)
  command = (cmd: PlaybackCommand) => this.send({ type: 'command', cmd })
  playTrack = (trackId?: string) => this.command({ kind: 'play', trackId })
  pause = () => this.command({ kind: 'pause' })
  seek = (positionSec: number) => this.command({ kind: 'seek', positionSec })
  next = () => this.command({ kind: 'next' })
  prev = () => this.command({ kind: 'prev' })
  chat = (text: string) => this.send({ type: 'chat', text })
  react = (emoji: string) => this.send({ type: 'react', emoji })
  rename = (name: string) => this.send({ type: 'rename', name })
  setMode = (mode: RoomMode) => this.send({ type: 'setMode', mode })
  transferHost = (memberId: string) => this.send({ type: 'transferHost', memberId })
  removeTrack = (trackId: string) => this.send({ type: 'queue', op: 'remove', trackId })
  moveTrack = (trackId: string, toIndex: number) => this.send({ type: 'queue', op: 'move', trackId, toIndex })
  moveListener = (listener: Point) => this.send({ type: 'spatial', listener })
  moveDevice = (memberId: string, pos: Point) => this.send({ type: 'spatial', device: { memberId, pos } })
  setSpatial = (enabled: boolean) => this.send({ type: 'spatial', enabled })
  importLink = (url: string) => this.send({ type: 'import', url })
  dismissImport = (id: string) => this.send({ type: 'importDismiss', id })

  /** Current track position as the room hears it, in seconds. */
  position(): number {
    return this.play ? positionAt(this.play, this.clock.serverNow()) : 0
  }

  dispose() {
    clearInterval(this.driftTimer)
    this.offVisibility()
    this.clock.stop()
    this.socket.close()
    this.engine.stop()
    void this.wakeLock?.release().catch(() => {})
  }

  // Internals ---------------------------------------------------------------
  private myName(state: RoomState, memberId: string) {
    return state.members.find((m) => m.id === memberId)?.name ?? 'Listener'
  }

  private onState(room: RoomState) {
    this.store.setState({ room })
    const me = this.store.getState().memberId
    const { spatial } = room
    const pos = me ? spatial.positions[me] : undefined
    this.engine.setGain(spatial.enabled && pos ? gainFor(pos, spatial.listener) : 1)
    const next = room.queue[room.queue.findIndex((t) => t.id === room.play.trackId) + 1]
    if (next && room.play.status === 'playing') void this.ensureLoaded(next.id, false)
  }

  private clockPair() {
    const ctx = this.engine.ctx
    const ts = typeof ctx.getOutputTimestamp === 'function' ? ctx.getOutputTimestamp() : undefined
    if (ts?.contextTime !== undefined && ts.performanceTime) {
      return { audioNow: ts.contextTime, clientNow: performance.timeOrigin + ts.performanceTime, latency: 0 }
    }
    const latency = (ctx as AudioContext & { outputLatency?: number }).outputLatency ?? ctx.baseLatency ?? 0
    return { audioNow: ctx.currentTime, clientNow: this.clock.clientNow(), latency }
  }

  private toAudioTime(serverTime: number) {
    const { audioNow, clientNow, latency } = this.clockPair()
    return serverToAudioTime(serverTime, this.clock.estimator.offset(), clientNow, audioNow, latency)
  }

  private serverTimeAtAudio(audioTime: number) {
    const { audioNow, clientNow, latency } = this.clockPair()
    return audioToServerTime(audioTime, this.clock.estimator.offset(), clientNow, audioNow, latency)
  }

  private trackUrl(trackId: string) {
    return this.store.getState().room?.queue.find((t) => t.id === trackId)?.url
  }

  private async ensureLoaded(trackId: string, report: boolean): Promise<boolean> {
    if (this.engine.isLoaded(trackId)) {
      if (report) this.send({ type: 'ready', trackId, status: 'ready' })
      return true
    }
    const url = this.trackUrl(trackId)
    if (!url) return false
    this.setTrackStatus(trackId, 'loading')
    const status = await this.engine.load(trackId, url)
    this.setTrackStatus(trackId, status)
    if (report) this.send({ type: 'ready', trackId, status })
    return status === 'ready'
  }

  private setTrackStatus(trackId: string, status: 'loading' | 'ready' | 'failed') {
    this.store.setState((s) => ({ trackStatus: { ...s.trackStatus, [trackId]: status } }))
  }

  private applyPlay(play: PlayState) {
    this.play = play
    this.updateWakeLock()
    switch (play.status) {
      case 'stopped':
        return this.engine.stop()
      case 'loading':
        this.engine.stop()
        return void this.ensureLoaded(play.trackId!, true)
      case 'paused':
        return this.engine.stop(play.startAtServerTime === null ? undefined : this.toAudioTime(play.startAtServerTime))
      case 'playing':
        return this.clock.onReady(() => {
          if (this.play === play) void this.startPlaying(play)
        })
    }
  }

  private async startPlaying(play: PlayState) {
    if (!play.trackId || play.startAtServerTime === null) return
    const ok = await this.ensureLoaded(play.trackId, !this.engine.isLoaded(play.trackId))
    if (!ok || this.play !== play) return
    this.engine.scheduleStart(play.trackId, play.positionSec, this.toAudioTime(play.startAtServerTime))
  }

  private checkDrift() {
    const play = this.play
    if (!this.clock.ready) return
    if (!play || play.status !== 'playing' || play.startAtServerTime === null || !play.trackId) return
    if (this.engine.currentTrack !== play.trackId) return
    const actual = this.engine.currentPosition()
    if (actual === null) return
    const audioNow = this.engine.ctx.currentTime
    if (this.serverTimeAtAudio(audioNow) < play.startAtServerTime) return
    const expected = positionAt(play, this.serverTimeAtAudio(audioNow))
    if (Math.abs(actual - expected) <= DRIFT_LIMIT_SEC) return
    const at = audioNow + RESYNC_LEAD_SEC
    this.engine.scheduleStart(play.trackId, positionAt(play, this.serverTimeAtAudio(at)), at)
  }

  private updateWakeLock() {
    const playing = this.play?.status === 'playing' || this.play?.status === 'loading'
    const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } }) : undefined
    if (playing && !this.wakeLock && nav?.wakeLock && document.visibilityState === 'visible') {
      nav.wakeLock.request('screen').then((l) => (this.wakeLock = l)).catch(() => {})
    } else if (!playing && this.wakeLock) {
      void this.wakeLock.release().catch(() => {})
      this.wakeLock = null
    }
  }

  private addReaction(memberId: string, emoji: string) {
    const id = ++this.reactionId
    this.store.setState((s) => ({ reactions: [...s.reactions, { id, memberId, emoji }].slice(-30) }))
    setTimeout(() => this.store.setState((s) => ({ reactions: s.reactions.filter((r) => r.id !== id) })), REACTION_TTL_MS)
  }
}
