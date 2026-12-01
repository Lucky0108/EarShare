'use client'
import { initials } from '@/lib/format'
import { EMPTY, useController, useIsHost, useRoomState } from './RoomContext'

const qualityColor = { good: 'text-accent', ok: 'text-warn', poor: 'text-danger' } as const

export function People() {
  const controller = useController()
  const isHost = useIsHost()
  const members = useRoomState((s) => s.room?.members ?? EMPTY)
  const hostId = useRoomState((s) => s.room?.hostId)
  const me = useRoomState((s) => s.memberId)
  const here = members.filter((m) => m.connected).length

  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex items-baseline justify-between">
        <h2 className="font-display text-xl font-semibold">People</h2>
        <span className="text-[13px] text-muted">{here} here</span>
      </div>
      <ul className="flex flex-col gap-2.5">
        {members.map((m) => (
          <li key={m.id} className={`flex items-center gap-3 ${m.connected ? '' : 'opacity-60'}`}>
            <span className="flex size-[34px] shrink-0 items-center justify-center rounded-[10px] bg-line text-[13px] font-semibold">{initials(m.name)}</span>
            <span className="min-w-0 flex-1 truncate text-sm">
              {m.name} {m.id === me && <span className="text-muted">(you)</span>}
            </span>
            {m.id === hostId && <span data-badge className="rounded-full bg-peer/15 px-2 py-0.5 text-[11px] font-semibold text-peer">HOST</span>}
            {isHost && m.id !== me && m.connected && (
              <button type="button" onClick={() => controller.transferHost(m.id)}
                className="rounded-lg px-2 py-1 text-xs text-muted hover:bg-surface-2 hover:text-text">Make host</button>
            )}
            <span className={`shrink-0 text-right text-xs tabular-nums ${m.connected && m.quality ? qualityColor[m.quality] : 'text-muted'}`}>
              {!m.connected ? 'reconnecting…' : m.rtt !== undefined ? `${Math.round(m.rtt)} ms` : 'syncing…'}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}
