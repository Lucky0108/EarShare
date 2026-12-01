'use client'
import { useMemo } from 'react'
import { EMPTY, useController, useRoomState } from './RoomContext'

/** Songs being fetched from links, shown under the queue for everyone in the room. */
export function ImportRows() {
  const controller = useController()
  const imports = useRoomState((s) => s.room?.imports ?? EMPTY)
  const members = useRoomState((s) => s.room?.members ?? EMPTY)
  const me = useRoomState((s) => s.memberId)
  const hostId = useRoomState((s) => s.room?.hostId)
  const names = useMemo(() => Object.fromEntries(members.map((m) => [m.id, m.name])), [members])

  if (!imports.length) return null
  return (
    <ul className="flex flex-col gap-1" aria-label="Songs being added">
      {imports.map((i) => {
        const failed = i.status === 'failed'
        const canDismiss = failed && (i.addedBy === me || hostId === me)
        return (
          <li key={i.id} className="flex items-center gap-2 rounded-[14px] p-1.5">
            <span className="flex w-5 justify-center pl-1.5">
              {failed
                ? <span className="size-2 rounded-full bg-danger" aria-hidden="true" />
                : <span className="size-3.5 animate-spin rounded-full border-2 border-peer/30 border-t-peer" aria-hidden="true" />}
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5 p-1.5">
              {i.title && <span className="truncate text-sm">{i.title}</span>}
              {failed ? (
                <span role="alert" className="text-xs text-danger">{i.error}</span>
              ) : (
                <span className="text-sm text-peer">{i.status === 'waiting' ? 'Waiting…' : 'Fetching…'}</span>
              )}
              <span className="truncate text-xs text-muted">{names[i.addedBy] ?? 'Someone who left'}</span>
            </span>
            {canDismiss && (
              <button type="button" onClick={() => controller.dismissImport(i.id)}
                className="h-11 rounded-[10px] px-3 text-[13px] text-muted hover:bg-surface-2 hover:text-text">Dismiss</button>
            )}
          </li>
        )
      })}
    </ul>
  )
}
