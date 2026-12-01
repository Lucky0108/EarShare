import { randomUUID } from 'node:crypto'
import type { Server } from 'node:http'
import { WebSocketServer, type WebSocket } from 'ws'
import {
  canPerform, computeLead, parseClientMessage, positionAt, qualityFor,
  type Capability, type ClientMessage, type ErrorCode, type PlayState, type PlaybackCommand, type RoomState, type ServerMessage,
} from '@musync/core'
import type { RoomManager } from '../rooms/manager'

export const READY_TIMEOUT_MS = 8000

interface Options {
  now?: () => number
  readyTimeoutMs?: number
}

interface Session {
  code?: string
  memberId?: string
}

interface PendingPlay {
  trackId: string
  positionSec: number
  timer: NodeJS.Timeout
}

/** Wires WebSocket clients to rooms: clock pings, room membership and scheduled playback. */
export function attachGateway(server: Server, manager: RoomManager, opts: Options = {}): WebSocketServer {
  const now = opts.now ?? Date.now
  const readyTimeoutMs = opts.readyTimeoutMs ?? READY_TIMEOUT_MS
  const wss = new WebSocketServer({ server, path: '/ws' })

  const roomSockets = new Map<string, Map<string, WebSocket>>() // code -> memberId -> socket
  const readiness = new Map<string, Map<string, Map<string, 'ready' | 'failed'>>>() // code -> trackId -> memberId -> status
  const pending = new Map<string, PendingPlay>() // code -> pending play

  const send = (ws: WebSocket, msg: ServerMessage) => {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg))
  }
  const broadcast = (code: string, msg: ServerMessage) => {
    const data = JSON.stringify(msg)
    for (const ws of roomSockets.get(code)?.values() ?? []) if (ws.readyState === ws.OPEN) ws.send(data)
  }
  const fail = (ws: WebSocket, code: ErrorCode, message: string) => send(ws, { type: 'error', code, message })

  manager.onChange((code, state) => {
    broadcast(code, { type: 'state', state })
    if (!state.members.length) {
      roomSockets.delete(code)
      readiness.delete(code)
      clearPending(code)
    }
  })

  function clearPending(code: string) {
    const p = pending.get(code)
    if (p) clearTimeout(p.timer)
    pending.delete(code)
  }

  function lead(state: RoomState): number {
    return computeLead(state.members.filter((m) => m.connected && m.rtt !== undefined).map((m) => m.rtt!))
  }

  function setPlay(code: string, play: PlayState) {
    manager.apply(code, { type: 'playback', play })
    broadcast(code, { type: 'scheduled', play })
  }

  function allReported(code: string, trackId: string): boolean {
    const state = manager.get(code)
    if (!state) return true
    const statuses = readiness.get(code)?.get(trackId)
    const online = roomSockets.get(code) ?? new Map()
    return state.members.filter((m) => m.connected && online.has(m.id)).every((m) => statuses?.has(m.id))
  }

  function startPlaying(code: string, trackId: string, positionSec: number) {
    const state = manager.get(code)
    if (!state || !state.queue.some((t) => t.id === trackId)) return
    setPlay(code, { status: 'playing', trackId, positionSec, startAtServerTime: now() + lead(state) })
  }

  function startPending(code: string) {
    const p = pending.get(code)
    clearPending(code)
    if (p) startPlaying(code, p.trackId, p.positionSec)
  }

  function requestPlay(code: string, trackId: string, positionSec: number) {
    clearPending(code)
    if (allReported(code, trackId)) return startPlaying(code, trackId, positionSec)
    setPlay(code, { status: 'loading', trackId, positionSec, startAtServerTime: null })
    pending.set(code, { trackId, positionSec, timer: setTimeout(() => startPending(code), readyTimeoutMs) })
  }

  function handleCommand(code: string, cmd: PlaybackCommand) {
    const state = manager.get(code)!
    const { play, queue } = state
    const index = queue.findIndex((t) => t.id === play.trackId)
    switch (cmd.kind) {
      case 'play': {
        const trackId = cmd.trackId ?? play.trackId ?? queue[0]?.id
        if (!trackId || !queue.some((t) => t.id === trackId)) return
        const resume = trackId === play.trackId && play.status === 'paused'
        return requestPlay(code, trackId, cmd.positionSec ?? (resume ? play.positionSec : 0))
      }
      case 'pause': {
        if (play.status === 'loading') {
          clearPending(code)
          return setPlay(code, { ...play, status: 'paused', startAtServerTime: null })
        }
        if (play.status !== 'playing') return
        const at = now() + lead(state)
        return setPlay(code, { status: 'paused', trackId: play.trackId, positionSec: positionAt(play, at), startAtServerTime: at })
      }
      case 'seek': {
        if (!play.trackId) return
        if (play.status === 'playing') {
          return setPlay(code, { ...play, positionSec: cmd.positionSec, startAtServerTime: now() + lead(state) })
        }
        if (play.status === 'loading') {
          const p = pending.get(code)
          if (p) p.positionSec = cmd.positionSec
          return setPlay(code, { ...play, positionSec: cmd.positionSec })
        }
        return setPlay(code, { status: 'paused', trackId: play.trackId, positionSec: cmd.positionSec, startAtServerTime: null })
      }
      case 'next':
      case 'prev': {
        const target = queue[index + (cmd.kind === 'next' ? 1 : -1)]
        if (!target) return
        return requestPlay(code, target.id, 0)
      }
    }
  }

  const CAPABILITY: Partial<Record<ClientMessage['type'], Capability>> = {
    command: 'playback', queue: 'queue', setMode: 'admin', transferHost: 'admin', spatial: 'spatial', chat: 'chat', react: 'chat',
    rename: 'chat', ready: 'chat', syncReport: 'chat',
  }

  function joinSocket(ws: WebSocket, session: Session, code: string, memberId: string) {
    session.code = code
    session.memberId = memberId
    let sockets = roomSockets.get(code)
    if (!sockets) roomSockets.set(code, (sockets = new Map()))
    const old = sockets.get(memberId)
    sockets.set(memberId, ws)
    if (old && old !== ws) old.close()
  }

  function handle(ws: WebSocket, session: Session, msg: ClientMessage, receivedAt: number) {
    if (msg.type === 'ping') return send(ws, { type: 'pong', t0: msg.t0, t1: receivedAt, t2: now() })

    if (msg.type === 'create' || msg.type === 'join') {
      if (session.code) return fail(ws, 'BAD_MESSAGE', 'Already in a room')
      const result = msg.type === 'create'
        ? manager.create(msg.deviceId, msg.name)
        : manager.connect(msg.roomCode.toUpperCase(), msg.deviceId, msg.name)
      if (!result) return fail(ws, 'ROOM_NOT_FOUND', 'That room does not exist or has ended')
      joinSocket(ws, session, result.state.code, result.member.id)
      return send(ws, { type: 'welcome', memberId: result.member.id, state: manager.get(result.state.code)!, serverTime: now() })
    }

    const { code, memberId } = session
    const state = code ? manager.get(code) : undefined
    if (!code || !memberId || !state) return fail(ws, 'FORBIDDEN', 'Join a room first')
    const cap = CAPABILITY[msg.type]
    if (cap && !canPerform(state, memberId, cap)) return fail(ws, 'FORBIDDEN', 'Only the host can do that right now')

    switch (msg.type) {
      case 'command':
        return handleCommand(code, msg.cmd)
      case 'ready': {
        let byTrack = readiness.get(code)
        if (!byTrack) readiness.set(code, (byTrack = new Map()))
        let statuses = byTrack.get(msg.trackId)
        if (!statuses) byTrack.set(msg.trackId, (statuses = new Map()))
        statuses.set(memberId, msg.status)
        if (pending.get(code)?.trackId === msg.trackId && allReported(code, msg.trackId)) startPending(code)
        return
      }
      case 'queue':
        if (msg.op === 'remove') {
          if (pending.get(code)?.trackId === msg.trackId) clearPending(code)
          manager.apply(code, { type: 'queueRemove', trackId: msg.trackId })
        } else {
          manager.apply(code, { type: 'queueMove', trackId: msg.trackId, toIndex: msg.toIndex ?? 0 })
        }
        return
      case 'setMode':
        return void manager.apply(code, { type: 'setMode', mode: msg.mode })
      case 'transferHost':
        return void manager.apply(code, { type: 'transferHost', memberId: msg.memberId })
      case 'spatial':
        return void manager.apply(code, { type: 'spatial', listener: msg.listener, device: msg.device, enabled: msg.enabled })
      case 'rename':
        return void manager.apply(code, { type: 'rename', memberId, name: msg.name })
      case 'syncReport':
        return void manager.apply(code, { type: 'sync', memberId, quality: qualityFor(msg.rtt, msg.jitter), rtt: msg.rtt })
      case 'chat': {
        const message = { id: randomUUID(), memberId, text: msg.text, at: now() }
        manager.apply(code, { type: 'chat', message })
        return broadcast(code, { type: 'chat', message })
      }
      case 'react':
        return broadcast(code, { type: 'reaction', memberId, emoji: msg.emoji })
    }
  }

  wss.on('connection', (ws) => {
    const session: Session = {}
    ws.on('message', (data) => {
      const receivedAt = now()
      const msg = parseClientMessage(data.toString())
      if (!msg) return fail(ws, 'BAD_MESSAGE', 'Could not understand that message')
      try {
        handle(ws, session, msg, receivedAt)
      } catch (err) {
        console.error('Failed to handle message', err)
        fail(ws, 'BAD_MESSAGE', 'Something went wrong handling that message')
      }
    })
    ws.on('close', () => {
      const { code, memberId } = session
      if (!code || !memberId) return
      const sockets = roomSockets.get(code)
      if (sockets?.get(memberId) !== ws) return
      sockets.delete(memberId)
      manager.disconnect(code, memberId)
      if (pending.has(code) && allReported(code, pending.get(code)!.trackId)) startPending(code)
    })
  })

  return wss
}
