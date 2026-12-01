import { randomUUID } from 'node:crypto'
import { createRoom, reduce, roomCode, type Member, type RoomAction, type RoomState } from '@earshare/core'
import { roomPrefix, type Storage } from '../storage'

export const RECONNECT_GRACE_MS = 15_000
export const EMPTY_ROOM_TTL_MS = 10 * 60_000

type Listener = (code: string, state: RoomState) => void

interface Options {
  now?: () => number
  codeFactory?: () => string
}

/** Owns every live room: membership, reconnect grace and cleanup of empty rooms. */
export class RoomManager {
  private rooms = new Map<string, RoomState>()
  private graceTimers = new Map<string, NodeJS.Timeout>()
  private expiryTimers = new Map<string, NodeJS.Timeout>()
  private listeners = new Set<Listener>()
  private expireListeners = new Set<(code: string) => void>()
  private readonly now: () => number
  private readonly codeFactory: () => string

  constructor(private readonly storage: Storage, opts: Options = {}) {
    this.now = opts.now ?? Date.now
    this.codeFactory = opts.codeFactory ?? (() => roomCode())
  }

  private newMember(deviceId: string, name: string): Member {
    return { id: randomUUID(), deviceId, name, joinedAt: this.now(), connected: true }
  }

  private freshCode(): string {
    for (let i = 0; i < 1000; i++) {
      const code = this.codeFactory()
      if (!this.rooms.has(code)) return code
    }
    throw new Error('Could not allocate a room code')
  }

  create(deviceId: string, name: string): { member: Member; state: RoomState } {
    const member = this.newMember(deviceId, name)
    const state = createRoom(this.freshCode(), member)
    this.rooms.set(state.code, state)
    return { member, state }
  }

  get(code: string): RoomState | undefined {
    return this.rooms.get(code)
  }

  apply(code: string, action: RoomAction): RoomState {
    const current = this.rooms.get(code)
    if (!current) throw new Error(`No room ${code}`)
    const next = reduce(current, action)
    this.rooms.set(code, next)
    if (action.type === 'memberLeft' && next.members.length === 0) this.scheduleExpiry(code)
    for (const l of this.listeners) l(code, next)
    return next
  }

  connect(code: string, deviceId: string, name: string): { member: Member; state: RoomState; reconnected: boolean } | undefined {
    const room = this.rooms.get(code)
    if (!room) return undefined
    this.cancel(this.expiryTimers, code)
    const existing = room.members.find((m) => m.deviceId === deviceId)
    if (existing) {
      this.cancel(this.graceTimers, existing.id)
      const state = this.apply(code, { type: 'memberConnection', memberId: existing.id, connected: true })
      return { member: state.members.find((m) => m.id === existing.id)!, state, reconnected: true }
    }
    const member = this.newMember(deviceId, name)
    const state = this.apply(code, { type: 'memberJoined', member })
    return { member, state, reconnected: false }
  }

  disconnect(code: string, memberId: string): void {
    const room = this.rooms.get(code)
    if (!room?.members.some((m) => m.id === memberId)) return
    this.apply(code, { type: 'memberConnection', memberId, connected: false })
    this.cancel(this.graceTimers, memberId)
    this.graceTimers.set(
      memberId,
      setTimeout(() => {
        this.graceTimers.delete(memberId)
        if (this.rooms.has(code)) this.apply(code, { type: 'memberLeft', memberId })
      }, RECONNECT_GRACE_MS),
    )
  }

  onChange(listener: Listener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** Called after an empty room has expired and been deleted. */
  onExpire(listener: (code: string) => void): () => void {
    this.expireListeners.add(listener)
    return () => this.expireListeners.delete(listener)
  }

  dispose(): void {
    for (const t of [...this.graceTimers.values(), ...this.expiryTimers.values()]) clearTimeout(t)
    this.graceTimers.clear()
    this.expiryTimers.clear()
  }

  private scheduleExpiry(code: string) {
    this.cancel(this.expiryTimers, code)
    this.expiryTimers.set(
      code,
      setTimeout(() => {
        this.expiryTimers.delete(code)
        this.rooms.delete(code)
        for (const l of this.expireListeners) l(code)
        this.storage.deletePrefix(roomPrefix(code)).catch((err) => console.error(`Failed to clean up room ${code}`, err))
      }, EMPTY_ROOM_TTL_MS),
    )
  }

  private cancel(map: Map<string, NodeJS.Timeout>, key: string) {
    const t = map.get(key)
    if (t) clearTimeout(t)
    map.delete(key)
  }
}
