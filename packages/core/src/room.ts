import type { ChatMessage, ImportEntry, Member, PlayState, Point, Quality, RoomMode, RoomState, Track } from './protocol'
import { circlePositions } from './spatial'

export const CHAT_LIMIT = 100

export const STOPPED: PlayState = { status: 'stopped', trackId: null, positionSec: 0, startAtServerTime: null }

export type RoomAction =
  | { type: 'memberJoined'; member: Member }
  | { type: 'memberLeft'; memberId: string }
  | { type: 'memberConnection'; memberId: string; connected: boolean }
  | { type: 'trackAdded'; track: Track }
  | { type: 'queueRemove'; trackId: string }
  | { type: 'queueMove'; trackId: string; toIndex: number }
  | { type: 'playback'; play: PlayState }
  | { type: 'setMode'; mode: RoomMode }
  | { type: 'transferHost'; memberId: string }
  | { type: 'spatial'; listener?: Point; device?: { memberId: string; pos: Point }; enabled?: boolean }
  | { type: 'chat'; message: ChatMessage }
  | { type: 'rename'; memberId: string; name: string }
  | { type: 'sync'; memberId: string; quality: Quality; rtt: number }
  | { type: 'importAdded'; entry: ImportEntry }
  | { type: 'importUpdated'; id: string; patch: Partial<Pick<ImportEntry, 'status' | 'title' | 'error'>> }
  | { type: 'importRemoved'; id: string }

export type Capability = 'playback' | 'upload' | 'queue' | 'spatial' | 'chat' | 'admin'

function layout(members: Member[]): Record<string, Point> {
  const points = circlePositions(members.length)
  return Object.fromEntries(members.map((m, i) => [m.id, points[i] as Point]))
}

export function createRoom(code: string, host: Member): RoomState {
  return {
    code,
    hostId: host.id,
    mode: 'everyone',
    members: [host],
    queue: [],
    play: STOPPED,
    spatial: { enabled: false, listener: { x: 0.5, y: 0.5 }, positions: layout([host]) },
    chat: [],
    imports: [],
  }
}

function updateMember(state: RoomState, memberId: string, patch: Partial<Member>): RoomState {
  return { ...state, members: state.members.map((m) => (m.id === memberId ? { ...m, ...patch } : m)) }
}

function nextHost(members: Member[]): string | undefined {
  const byAge = [...members].sort((a, b) => a.joinedAt - b.joinedAt)
  return (byAge.find((m) => m.connected) ?? byAge[0])?.id
}

export function reduce(state: RoomState, action: RoomAction): RoomState {
  switch (action.type) {
    case 'memberJoined': {
      const members = [...state.members.filter((m) => m.id !== action.member.id), action.member]
      return { ...state, members, spatial: { ...state.spatial, positions: layout(members) } }
    }
    case 'memberLeft': {
      const members = state.members.filter((m) => m.id !== action.memberId)
      const { [action.memberId]: _gone, ...positions } = state.spatial.positions
      const hostId = state.hostId === action.memberId ? (nextHost(members) ?? state.hostId) : state.hostId
      return { ...state, members, hostId, spatial: { ...state.spatial, positions } }
    }
    case 'memberConnection':
      return updateMember(state, action.memberId, { connected: action.connected })
    case 'rename':
      return updateMember(state, action.memberId, { name: action.name })
    case 'sync':
      return updateMember(state, action.memberId, { quality: action.quality, rtt: action.rtt })
    case 'importAdded':
      return { ...state, imports: [...state.imports, action.entry] }
    case 'importUpdated':
      return { ...state, imports: state.imports.map((i) => (i.id === action.id ? { ...i, ...action.patch } : i)) }
    case 'importRemoved':
      return { ...state, imports: state.imports.filter((i) => i.id !== action.id) }
    case 'trackAdded':
      return { ...state, queue: [...state.queue, action.track] }
    case 'queueRemove': {
      const queue = state.queue.filter((t) => t.id !== action.trackId)
      const play = state.play.trackId === action.trackId ? STOPPED : state.play
      return { ...state, queue, play }
    }
    case 'queueMove': {
      const track = state.queue.find((t) => t.id === action.trackId)
      if (!track) return state
      const rest = state.queue.filter((t) => t.id !== action.trackId)
      const at = Math.min(Math.max(0, action.toIndex), rest.length)
      return { ...state, queue: [...rest.slice(0, at), track, ...rest.slice(at)] }
    }
    case 'playback':
      return { ...state, play: action.play }
    case 'setMode':
      return { ...state, mode: action.mode }
    case 'transferHost':
      return state.members.some((m) => m.id === action.memberId) ? { ...state, hostId: action.memberId } : state
    case 'spatial': {
      const spatial = { ...state.spatial }
      if (action.listener) spatial.listener = action.listener
      if (action.enabled !== undefined) spatial.enabled = action.enabled
      if (action.device && state.members.some((m) => m.id === action.device!.memberId)) {
        spatial.positions = { ...spatial.positions, [action.device.memberId]: action.device.pos }
      }
      return { ...state, spatial }
    }
    case 'chat':
      return { ...state, chat: [...state.chat, action.message].slice(-CHAT_LIMIT) }
  }
}

const HOST_ONLY_IN_HOST_MODE: ReadonlySet<Capability> = new Set(['playback', 'upload', 'queue', 'spatial'])

export function canPerform(state: RoomState, memberId: string, cap: Capability): boolean {
  if (!state.members.some((m) => m.id === memberId)) return false
  const isHost = state.hostId === memberId
  if (cap === 'admin') return isHost
  if (cap === 'chat') return true
  if (state.mode === 'host' && HOST_ONLY_IN_HOST_MODE.has(cap)) return isHost
  return true
}
