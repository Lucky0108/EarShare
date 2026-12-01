'use client'
import { IconNext, IconPause, IconPlay, IconPrev } from '../icons'
import { useCan, useController, useRoomState } from './RoomContext'

export function Transport({ big = false }: { big?: boolean }) {
  const controller = useController()
  const can = useCan('playback')
  const status = useRoomState((s) => s.room?.play.status ?? 'stopped')
  const hasQueue = useRoomState((s) => (s.room?.queue.length ?? 0) > 0)
  const active = status === 'playing' || status === 'loading'
  const main = big ? 'size-[88px]' : 'size-[84px]'
  const disabled = !can || (!active && !hasQueue)

  return (
    <div className="flex flex-col items-center gap-3">
      <div className="flex items-center justify-center gap-7">
        <button type="button" aria-label="Previous song" disabled={!can} onClick={controller.prev}
          className="flex size-14 items-center justify-center rounded-full transition hover:bg-surface-2 disabled:opacity-35">
          <IconPrev />
        </button>
        <button type="button" aria-label={active ? 'Pause for everyone' : 'Play for everyone'} disabled={disabled}
          onClick={() => (active ? controller.pause() : controller.playTrack())}
          className={`${main} flex items-center justify-center rounded-full bg-accent text-ink transition hover:bg-accent-hi active:scale-95 disabled:bg-surface-2 disabled:text-faint`}>
          {active ? <IconPause /> : <IconPlay />}
        </button>
        <button type="button" aria-label="Next song" disabled={!can} onClick={controller.next}
          className="flex size-14 items-center justify-center rounded-full transition hover:bg-surface-2 disabled:opacity-35">
          <IconNext />
        </button>
      </div>
      {!can && <p className="text-xs font-medium uppercase tracking-[0.08em] text-faint">Host only · the host is in control</p>}
    </div>
  )
}
