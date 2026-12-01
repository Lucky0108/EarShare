'use client'
import { IconBars, IconTrash, IconUp } from '../icons'
import { formatTime } from '@/lib/format'
import { useMemo } from 'react'
import { EMPTY, useCan, useController, useRoomState } from './RoomContext'
import { ImportRows } from './ImportRows'
import { Uploader } from './Uploader'

export function Queue() {
  const controller = useController()
  const canPlay = useCan('playback')
  const canEdit = useCan('queue')
  const queue = useRoomState((s) => s.room?.queue ?? EMPTY)
  const playingId = useRoomState((s) => s.room?.play.trackId)
  const trackStatus = useRoomState((s) => s.trackStatus)
  const importing = useRoomState((s) => (s.room?.imports.length ?? 0) > 0)
  const members = useRoomState((s) => s.room?.members ?? EMPTY)
  const names = useMemo(() => Object.fromEntries(members.map((m) => [m.id, m.name])), [members])

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-baseline justify-between">
        <h2 className="font-display text-xl font-semibold">Queue</h2>
        <span className="text-[13px] text-muted">{queue.length} {queue.length === 1 ? 'song' : 'songs'}</span>
      </div>
      <Uploader />
      {queue.length === 0 ? (importing ? null : (
        <p className="rounded-2xl border border-line px-4 py-6 text-center text-sm text-muted">No songs yet. Add a few and press play.</p>
      )) : (
        <ol className="flex flex-col gap-1">
          {queue.map((t, i) => {
            const playing = t.id === playingId
            return (
              <li key={t.id} className={`group flex items-center gap-2 rounded-[14px] border p-1.5 ${playing ? 'border-accent/35 bg-accent/8' : 'border-transparent hover:bg-surface'}`}>
                <button type="button" aria-label={`Play ${t.title}`} disabled={!canPlay} onClick={() => controller.playTrack(t.id)}
                  className="flex min-w-0 flex-1 items-center gap-3 rounded-[10px] p-1.5 text-left disabled:cursor-default">
                  <span className="flex w-5 justify-center text-[13px] text-faint">
                    {playing ? <IconBars className="text-accent" /> : i + 1}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className={`truncate text-sm ${playing ? 'font-semibold' : ''}`}>{t.title}</span>
                    <span className="truncate text-xs text-muted">
                      {names[t.addedBy] ?? 'Someone who left'}
                      {trackStatus[t.id] === 'failed' && <span className="text-danger"> · can&apos;t play on this device</span>}
                      {trackStatus[t.id] === 'loading' && <span className="text-peer"> · loading…</span>}
                    </span>
                  </span>
                  <span className="text-xs text-muted tabular-nums">{formatTime(t.durationSec)}</span>
                </button>
                {canEdit && (
                  <span className="flex opacity-100 transition sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100">
                    {i > 0 && (
                      <button type="button" aria-label={`Move ${t.title} up`} onClick={() => controller.moveTrack(t.id, i - 1)}
                        className="flex size-11 items-center justify-center rounded-[10px] text-muted hover:bg-surface-2 hover:text-text"><IconUp /></button>
                    )}
                    <button type="button" aria-label={`Remove ${t.title}`} onClick={() => controller.removeTrack(t.id)}
                      className="flex size-11 items-center justify-center rounded-[10px] text-muted hover:bg-surface-2 hover:text-danger"><IconTrash /></button>
                  </span>
                )}
              </li>
            )
          })}
        </ol>
      )}
      <ImportRows />
    </div>
  )
}
